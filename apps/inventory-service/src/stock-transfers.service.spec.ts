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
    inventoryItem: {
      findMany: jest.fn().mockResolvedValue([{ id: 'i1', name: 'Widget', status: 'ACTIVE' }]),
    },
    stockBalance: { findMany: jest.fn().mockResolvedValue([]) },
    variantBalance: { findMany: jest.fn().mockResolvedValue([]) },
    stockTransferLine: { deleteMany: jest.fn().mockResolvedValue({ count: 1 }) },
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
      findFirst: jest.fn().mockResolvedValue({ name: 'Main Store' }),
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
        findFirst: jest.fn().mockResolvedValue({ name: 'Main Store' }),
      },
      inventoryItem: {
        findMany: jest.fn().mockResolvedValue([{ id: 'i1', name: 'Widget', status: 'ACTIVE' }]),
      },
      stockBalance: { findMany: jest.fn().mockResolvedValue([{ itemId: 'i1', quantity: D(40) }]) },
      variantBalance: {
        findMany: jest.fn().mockResolvedValue([
          { itemId: 'i1', quantity: D(10), variant: { name: 'Red' } },
          { itemId: 'i1', quantity: D(30), variant: { name: 'Blue' } },
        ]),
      },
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

describe('InventoryService transfer orders - stock check by variant and editing', () => {
  const place = (variant: string | null, quantity: string) => {
    const create = jest.fn().mockResolvedValue({ id: 't1', lines: [] });
    const base = setup('PENDING_APPROVAL', [line()]).tx;
    const tx = {
      ...base,
      inventoryItem: {
        findMany: jest.fn().mockResolvedValue([{ id: 'i1', name: 'Widget', status: 'ACTIVE' }]),
      },
      stockBalance: { findMany: jest.fn().mockResolvedValue([{ itemId: 'i1', quantity: D(40) }]) },
      variantBalance: {
        findMany: jest.fn().mockResolvedValue([
          { itemId: 'i1', quantity: D(10), variant: { name: 'Red' } },
          { itemId: 'i1', quantity: D(30), variant: { name: 'Blue' } },
        ]),
      },
      stockTransfer: { ...base.stockTransfer, create },
    };
    const prisma = { $transaction: (fn: (t: typeof tx) => unknown) => fn(tx) };
    const service = new InventoryService(prisma as unknown as PrismaService);
    return {
      create,
      placed: service.createTransfer('t', 'u', {
        transferDate: '2026-11-24',
        sourceLocationId: 'a',
        destinationLocationId: 'b',
        lines: [{ itemId: 'i1', variant, quantity }],
      }),
    };
  };

  it('limits a variant line to that variant, not the item total of 40', async () => {
    const { placed, create } = place('Red', '11');
    await expect(placed).rejects.toThrow('Only 10 of Widget (Red) at Main Store');
    expect(create).not.toHaveBeenCalled();
  });

  it('places a variant line within that variant', async () => {
    const { placed } = place('Red', '10');
    await expect(placed).resolves.toBeDefined();
  });

  it('keeps a line with no variant to stock no variant accounts for', async () => {
    const { placed } = place(null, '5');
    await expect(placed).rejects.toThrow(/without a variant.*choose a variant/);
  });

  it('edits a transfer waiting for approval, replacing its lines and re-checking stock', async () => {
    const { service, update, tx } = setup('PENDING_APPROVAL', [line()]);
    tx.stockBalance.findMany.mockResolvedValue([{ itemId: 'i1', quantity: D(40) }]);
    await service.updateTransfer('t', 't1', {
      transferDate: '2026-11-25',
      sourceLocationId: 'a',
      destinationLocationId: 'b',
      lines: [{ itemId: 'i1', quantity: '30' }],
    });
    expect(tx.stockTransferLine.deleteMany).toHaveBeenCalled();
    expect(update.mock.calls[0][0]).toMatchObject({
      data: { reference: 'TRF-1', sourceLocationId: 'a' },
    });
    await expect(
      service.updateTransfer('t', 't1', {
        transferDate: '2026-11-25',
        sourceLocationId: 'a',
        destinationLocationId: 'b',
        lines: [{ itemId: 'i1', quantity: '41' }],
      }),
    ).rejects.toThrow('Only 40 of Widget at Main Store');
  });

  it.each(['IN_TRANSIT', 'PARTIALLY_RECEIVED', 'RECEIVED', 'REJECTED', 'CANCELLED'])(
    'cannot edit a %s transfer',
    async (status) => {
      const { service, update } = setup(status, [line()]);
      await expect(
        service.updateTransfer('t', 't1', {
          transferDate: '2026-11-25',
          sourceLocationId: 'a',
          destinationLocationId: 'b',
          lines: [{ itemId: 'i1', quantity: '1' }],
        }),
      ).rejects.toThrow(/waiting for approval/);
      expect(update).not.toHaveBeenCalled();
    },
  );
});

describe('InventoryService transfer orders - approval', () => {
  it('approving sends the stock: the transfer goes straight to in transit and records who', async () => {
    // Every line already fully sent, so no stock is touched here: this checks the status and who.
    const { service, update } = setup('PENDING_APPROVAL', [line({ dispatchedQuantity: D(100) })]);
    await service.approveTransfer('t', 'approver', 't1');
    expect(update.mock.calls[0][0]).toMatchObject({
      data: { status: 'IN_TRANSIT', approvedBy: 'approver' },
    });
  });

  it('fails the approval, moving nothing, when the source cannot supply a line', async () => {
    const { service, update, tx } = setup('PENDING_APPROVAL', [line()]);
    // The item lock finds nothing, so the approval throws before any stock moves.
    (tx as unknown as { $queryRaw: jest.Mock }).$queryRaw.mockResolvedValue([]);
    await expect(service.approveTransfer('t', 'approver', 't1')).rejects.toThrow();
    expect(update).not.toHaveBeenCalled();
  });

  it('rejects with a reason', async () => {
    const { service, update } = setup('PENDING_APPROVAL', [line()]);
    await service.rejectTransfer('t', 'approver', 't1', 'Not needed');
    expect(update.mock.calls[0][0]).toMatchObject({
      data: { status: 'REJECTED', rejectionReason: 'Not needed' },
    });
  });

  it.each(['IN_TRANSIT', 'PARTIALLY_RECEIVED', 'REJECTED', 'CANCELLED'])(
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
  it('cancels a transfer waiting for approval', async () => {
    const { service, update } = setup('PENDING_APPROVAL', [line()]);
    await service.cancelTransfer('t', 't1');
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ data: { status: 'CANCELLED' } }));
  });

  it.each(['APPROVED', 'IN_TRANSIT', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CLOSED'])(
    'cannot cancel a %s transfer',
    async (status) => {
      const { service, update } = setup(status, [line()]);
      await expect(service.cancelTransfer('t', 't1')).rejects.toThrow(/waiting for approval/);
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

describe('InventoryService transfer orders - cancel in transit', () => {
  it.each(['PENDING_APPROVAL', 'APPROVED', 'RECEIVED', 'CLOSED', 'CANCELLED', 'REJECTED'])(
    'only a transfer in transit can be cancelled this way, not a %s one',
    async (status) => {
      const { service, update } = setup(status, [line({ dispatchedQuantity: D(100) })]);
      await expect(service.cancelInTransitTransfer('t', 'u', 't1')).rejects.toThrow(
        /in transit can be cancelled/,
      );
      expect(update).not.toHaveBeenCalled();
    },
  );

  it('will not cancel once part has been received', async () => {
    const part = setup('PARTIALLY_RECEIVED', [
      line({ dispatchedQuantity: D(100), receivedQuantity: D(40) }),
    ]);
    await expect(part.service.cancelInTransitTransfer('t', 'u', 't1')).rejects.toThrow(
      /can no longer be cancelled/,
    );
    // Even if the status were stale, received units on a line stop the cancel.
    const stale = setup('IN_TRANSIT', [
      line({ dispatchedQuantity: D(100), missingQuantity: D(1) }),
    ]);
    await expect(stale.service.cancelInTransitTransfer('t', 'u', 't1')).rejects.toThrow(
      /can no longer be cancelled/,
    );
    expect(part.update).not.toHaveBeenCalled();
    expect(stale.update).not.toHaveBeenCalled();
  });
});

describe('InventoryService transfer orders - receive guards', () => {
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
    const pending = setup('IN_TRANSIT', [line()]);
    await expect(receive(pending.service, { receivedQuantity: '1' })).rejects.toThrow(
      /exceed what is in transit/,
    );
  });

  it('will not receive a transfer that is not under way', async () => {
    for (const status of [
      'PENDING_APPROVAL',
      'APPROVED',
      'REJECTED',
      'CANCELLED',
      'CLOSED',
      'RECEIVED',
    ]) {
      const { service } = setup(status, [line({ dispatchedQuantity: D(10) })]);
      await expect(receive(service, { receivedQuantity: '1' })).rejects.toThrow();
    }
  });

  it('needs a quantity on at least one line', async () => {
    const { service } = setup('IN_TRANSIT', [line({ dispatchedQuantity: D(10) })]);
    await expect(receive(service, { receivedQuantity: '0' })).rejects.toThrow(/at least one line/);
  });
});
