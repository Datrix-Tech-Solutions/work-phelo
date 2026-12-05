import { InventoryService } from './inventory.service';
import { PrismaService } from './prisma/prisma.service';
import { Prisma } from '../prisma/generated/client';

const D = (v: number | string) => new Prisma.Decimal(v);

// No database: a stand-in client lets the transfer order's rules be checked on their own.
const setup = (status: string, lines: Record<string, unknown>[] = []) => {
  const update = jest
    .fn<unknown, [{ data: object }]>()
    .mockImplementation(({ data }: { data: object }) => ({ id: 't1', ...data }));
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([]),
    stockTransfer: {
      findFirst: jest.fn().mockResolvedValue({
        id: 't1',
        reference: 'TRF-1',
        status,
        sourceLocationId: 'a',
        destinationLocationId: 'b',
        lines,
      }),
      update,
    },
    stockLocation: {
      findMany: jest.fn().mockResolvedValue([
        { id: 'a', status: 'ACTIVE' },
        { id: 'b', status: 'ACTIVE' },
      ]),
    },
  };
  const prisma = { $transaction: (fn: (t: typeof tx) => unknown) => fn(tx) };
  return { service: new InventoryService(prisma as unknown as PrismaService), update, tx };
};

const line = (over: Record<string, unknown> = {}) => ({
  id: 'l1',
  itemId: 'i1',
  variantName: null,
  requestedQuantity: D(100),
  dispatchedQuantity: D(0),
  receivedQuantity: D(0),
  damagedQuantity: D(0),
  missingQuantity: D(0),
  ...over,
});

describe('InventoryService transfer orders - payload', () => {
  it('places a transfer for approval with its lines and no tenantId on them', async () => {
    const create = jest
      .fn<Promise<unknown>, [unknown]>()
      .mockResolvedValue({ id: 't1', lines: [] });
    const tx = {
      stockLocation: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'a', status: 'ACTIVE' },
          { id: 'b', status: 'ACTIVE' },
        ]),
      },
      inventoryItem: { findMany: jest.fn().mockResolvedValue([{ status: 'ACTIVE' }]) },
      stockTransfer: { create },
    };
    const prisma = { $transaction: (fn: (t: typeof tx) => unknown) => fn(tx) };
    const service = new InventoryService(prisma as unknown as PrismaService);
    await service.createTransfer('tenant-1', 'user-1', {
      transferDate: '2026-11-24',
      sourceLocationId: 'a',
      destinationLocationId: 'b',
      lines: [{ itemId: 'i1', variant: 'Red', quantity: '5' }],
    });
    const args = create.mock.calls[0][0] as {
      data: { status: string; createdBy: string; reference: string; lines: { create: object[] } };
    };
    expect(args.data.status).toBe('PENDING_APPROVAL');
    expect(args.data.createdBy).toBe('user-1');
    expect(args.data.reference).toMatch(/^TRF-20261124-/);
    expect(args.data.lines.create[0]).not.toHaveProperty('tenantId');
    expect(args.data.lines.create[0]).toMatchObject({ itemId: 'i1', variantName: 'Red' });
  });

  it('refuses the same warehouse on both sides, and a repeated item', () => {
    const { service } = setup('APPROVED');
    expect(() =>
      service.createTransfer('t', 'u', {
        transferDate: '2026-11-24',
        sourceLocationId: 'a',
        destinationLocationId: 'a',
        lines: [{ itemId: 'i1', quantity: '1' }],
      }),
    ).toThrow(/must differ/);
    expect(() =>
      service.createTransfer('t', 'u', {
        transferDate: '2026-11-24',
        sourceLocationId: 'a',
        destinationLocationId: 'b',
        lines: [
          { itemId: 'i1', quantity: '1' },
          { itemId: 'i1', quantity: '2' },
        ],
      }),
    ).toThrow(/only appear once/);
  });
});

describe('InventoryService transfer orders - approval', () => {
  it('approves and records who', async () => {
    const { service, update } = setup('PENDING_APPROVAL', [line()]);
    await service.approveTransfer('t', 'approver', 't1');
    expect(update.mock.calls[0][0]).toMatchObject({
      data: { status: 'APPROVED', approvedBy: 'approver' },
    });
  });

  it('rejects with a reason', async () => {
    const { service, update } = setup('PENDING_APPROVAL', [line()]);
    await service.rejectTransfer('t', 'approver', 't1', 'Not needed');
    expect(update.mock.calls[0][0]).toMatchObject({
      data: { status: 'REJECTED', rejectionReason: 'Not needed' },
    });
  });

  it.each(['APPROVED', 'IN_TRANSIT', 'REJECTED', 'CANCELLED'])(
    'cannot approve or reject a %s transfer',
    async (status) => {
      const { service, update } = setup(status, [line()]);
      await expect(service.approveTransfer('t', 'u', 't1')).rejects.toThrow(/waiting for approval/);
      await expect(service.rejectTransfer('t', 'u', 't1', 'x')).rejects.toThrow(
        /waiting for approval/,
      );
      expect(update).not.toHaveBeenCalled();
    },
  );
});

describe('InventoryService transfer orders - cancel and close', () => {
  it.each(['PENDING_APPROVAL', 'APPROVED'])('cancels a %s transfer', async (status) => {
    const { service, update } = setup(status, [line()]);
    await service.cancelTransfer('t', 't1');
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ data: { status: 'CANCELLED' } }));
  });

  it.each(['IN_TRANSIT', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CLOSED'])(
    'cannot cancel a %s transfer',
    async (status) => {
      const { service, update } = setup(status, [line()]);
      await expect(service.cancelTransfer('t', 't1')).rejects.toThrow(/not been dispatched/);
      expect(update).not.toHaveBeenCalled();
    },
  );

  it('closes a part-received transfer with nothing left in transit', async () => {
    const { service, update } = setup('PARTIALLY_RECEIVED', [
      line({ dispatchedQuantity: D(60), receivedQuantity: D(60) }),
    ]);
    await service.closeTransfer('t', 't1');
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ data: { status: 'CLOSED' } }));
  });

  it('will not close while stock is still in transit', async () => {
    const { service, update } = setup('PARTIALLY_RECEIVED', [
      line({ dispatchedQuantity: D(60), receivedQuantity: D(40) }),
    ]);
    await expect(service.closeTransfer('t', 't1')).rejects.toThrow(/still in transit/);
    expect(update).not.toHaveBeenCalled();
  });

  it.each(['PENDING_APPROVAL', 'APPROVED', 'IN_TRANSIT', 'RECEIVED'])(
    'cannot close a %s transfer',
    async (status) => {
      const { service } = setup(status, [line()]);
      await expect(service.closeTransfer('t', 't1')).rejects.toThrow(/part-received/);
    },
  );
});

describe('InventoryService transfer orders - dispatch and receive guards', () => {
  const dispatch = (service: InventoryService, quantity = '10') =>
    service.dispatchTransfer('t', 'u', 't1', {
      dispatchDate: '2026-11-24',
      lines: [{ lineId: 'l1', quantity }],
    });

  it('will not dispatch before approval', async () => {
    const { service } = setup('PENDING_APPROVAL', [line()]);
    await expect(dispatch(service)).rejects.toThrow(/must be approved/);
  });

  it.each(['REJECTED', 'CANCELLED', 'CLOSED', 'RECEIVED'])(
    'will not dispatch a %s transfer',
    async (status) => {
      const { service } = setup(status, [line()]);
      await expect(dispatch(service)).rejects.toThrow();
    },
  );

  it('will not dispatch more than is requested and not yet dispatched', async () => {
    const { service } = setup('APPROVED', [line({ dispatchedQuantity: D(95) })]);
    await expect(dispatch(service, '6')).rejects.toThrow(/exceeds what is requested/);
  });

  it('refuses an unknown line and a repeated line', async () => {
    const { service } = setup('APPROVED', [line()]);
    await expect(
      service.dispatchTransfer('t', 'u', 't1', {
        dispatchDate: '2026-11-24',
        lines: [{ lineId: 'nope', quantity: '1' }],
      }),
    ).rejects.toThrow(/line not found/);
    expect(() =>
      service.dispatchTransfer('t', 'u', 't1', {
        dispatchDate: '2026-11-24',
        lines: [
          { lineId: 'l1', quantity: '1' },
          { lineId: 'l1', quantity: '1' },
        ],
      }),
    ).toThrow(/only appear once/);
  });

  const receive = (service: InventoryService, body: object) =>
    service.receiveTransfer('t', 'u', 't1', {
      receiveDate: '2026-11-25',
      lines: [{ lineId: 'l1', ...body }],
    } as never);

  it('will not receive before anything is dispatched, or past what is in transit', async () => {
    const { service } = setup('IN_TRANSIT', [line({ dispatchedQuantity: D(60) })]);
    await expect(
      receive(service, { receivedQuantity: '50', damagedQuantity: '8', missingQuantity: '3' }),
    ).rejects.toThrow(/exceed what is in transit/);
    const pending = setup('APPROVED', [line()]);
    await expect(receive(pending.service, { receivedQuantity: '1' })).rejects.toThrow(
      /exceed what is in transit/,
    );
  });

  it('will not receive a transfer that is not under way', async () => {
    for (const status of ['PENDING_APPROVAL', 'REJECTED', 'CANCELLED', 'CLOSED', 'RECEIVED']) {
      const { service } = setup(status, [line({ dispatchedQuantity: D(10) })]);
      await expect(receive(service, { receivedQuantity: '1' })).rejects.toThrow();
    }
  });

  it('needs a quantity on at least one line', async () => {
    const { service } = setup('IN_TRANSIT', [line({ dispatchedQuantity: D(10) })]);
    await expect(receive(service, { receivedQuantity: '0' })).rejects.toThrow(/at least one line/);
  });
});
