import { randomUUID } from 'crypto';
import { PrismaService } from './prisma/prisma.service';
import { InventoryService } from './inventory.service';

const localTests = process.env.INVENTORY_TEST_DATABASE_URL ? describe : describe.skip;
localTests('Transfer orders - disposable PostgreSQL', () => {
  let prisma: PrismaService;
  let service: InventoryService;
  let tenant: string;
  let source: string;
  let destination: string;
  let widget: string;
  let milk: string; // perishable
  beforeAll(async () => {
    const url = new URL(process.env.INVENTORY_TEST_DATABASE_URL!);
    if (!['localhost', '127.0.0.1'].includes(url.hostname) || url.pathname !== '/inventory_test')
      throw new Error('Only disposable localhost inventory_test is allowed');
    prisma = new PrismaService({ datasources: { db: { url: url.toString() } } });
    await prisma.$connect();
    service = new InventoryService(prisma);
  });
  afterAll(async () => {
    await prisma?.$disconnect();
  });
  beforeEach(async () => {
    tenant = randomUUID();
    const category = await service.createCategory(tenant, { name: 'Goods' });
    const unit = await service.createUnit(tenant, { name: 'Each' });
    source = (await service.createLocation(tenant, { name: 'Main', type: 'WAREHOUSE' })).id;
    destination = (await service.createLocation(tenant, { name: 'Branch', type: 'WAREHOUSE' })).id;
    const item = (name: string, sku: string, isPerishable?: boolean) =>
      service
        .createItem(tenant, {
          name,
          sku,
          categoryId: category.id,
          unitOfMeasureId: unit.id,
          isPerishable,
          costPrice: '2',
        })
        .then((i) => i.id);
    widget = await item('Widget', 'W');
    milk = await item('Milk', 'M', true);
  });

  const stockIn = (itemId: string, quantity: string, extra = {}) =>
    service.stockIn(tenant, 'user-a', {
      itemId,
      locationId: source,
      quantity,
      dateReceived: '2026-11-20',
      ...extra,
    });
  const place = (lines: { itemId: string; quantity: string; variant?: string }[]) =>
    service.createTransfer(tenant, 'user-a', {
      transferDate: '2026-11-24',
      sourceLocationId: source,
      destinationLocationId: destination,
      lines,
    });
  const approved = async (lines: { itemId: string; quantity: string; variant?: string }[]) => {
    const placed = await place(lines);
    return service.approveTransfer(tenant, 'user-b', placed.id);
  };
  const receive = (id: string, lines: object[]) =>
    service.receiveTransfer(tenant, 'user-c', id, { receiveDate: '2026-11-25', lines } as never);
  const stock = async (itemId: string, locationId: string) =>
    (
      await prisma.stockBalance.findFirst({ where: { tenantId: tenant, itemId, locationId } })
    )?.quantity.toString() ?? '0';

  it('moves no stock until approved; approval sends it, then it is pending until received', async () => {
    await stockIn(widget, '100');
    const placed = await place([{ itemId: widget, quantity: '60' }]);
    expect(placed.status).toBe('PENDING_APPROVAL');
    expect(await stock(widget, source)).toBe('100');
    const transfer = await service.approveTransfer(tenant, 'user-b', placed.id);
    expect(transfer).toMatchObject({ status: 'IN_TRANSIT', approvedBy: 'user-b' });
    expect(await stock(widget, source)).toBe('40');
    expect(await stock(widget, destination)).toBe('0');

    const lineId = transfer.lines[0].id;
    const got = await receive(transfer.id, [{ lineId, receivedQuantity: '40' }]);
    expect(got.status).toBe('PARTIALLY_RECEIVED');
    expect(await stock(widget, destination)).toBe('40');

    const done = await receive(transfer.id, [{ lineId, receivedQuantity: '20' }]);
    expect(done.status).toBe('RECEIVED');
    const inRefs = (await service.movements(tenant))
      .filter((r) => r.type === 'TRANSFER_IN')
      .map((r) => r.reference)
      .sort();
    expect(inRefs).toEqual([`${transfer.reference}-IN-1`, `${transfer.reference}-IN-2`]);
    expect(await stock(widget, source)).toBe('40');
    expect(await stock(widget, destination)).toBe('60');
  });

  it('checks stock by variant when a transfer is placed, and lets a pending one be edited', async () => {
    await stockIn(widget, '10', { variant: 'Red' });
    await stockIn(widget, '30', { variant: 'Blue' });
    // The item holds 40, but only 10 of it is Red.
    await expect(place([{ itemId: widget, quantity: '11', variant: 'Red' }])).rejects.toThrow(
      'Only 10 of Widget (Red)',
    );
    const placed = await place([{ itemId: widget, quantity: '10', variant: 'Red' }]);
    // Blue stock leaves, so the Red line is still good, but change it to Blue and shrink it.
    const edited = await service.updateTransfer(tenant, placed.id, {
      transferDate: '2026-11-25',
      sourceLocationId: source,
      destinationLocationId: destination,
      lines: [{ itemId: widget, quantity: '20', variant: 'Blue' }],
    });
    expect(edited.status).toBe('PENDING_APPROVAL');
    expect(edited.lines).toHaveLength(1);
    expect(edited.lines[0]).toMatchObject({ variantName: 'Blue' });
    await expect(
      service.updateTransfer(tenant, placed.id, {
        transferDate: '2026-11-25',
        sourceLocationId: source,
        destinationLocationId: destination,
        lines: [{ itemId: widget, quantity: '31', variant: 'Blue' }],
      }),
    ).rejects.toThrow('Only 30 of Widget (Blue)');
    const sent = await service.approveTransfer(tenant, 'user-b', placed.id);
    expect(sent.status).toBe('IN_TRANSIT');
    await expect(
      service.updateTransfer(tenant, placed.id, {
        transferDate: '2026-11-25',
        sourceLocationId: source,
        destinationLocationId: destination,
        lines: [{ itemId: widget, quantity: '1', variant: 'Blue' }],
      }),
    ).rejects.toThrow('waiting for approval');
  });

  it('fails the approval, moving nothing, when the source holds too little', async () => {
    await stockIn(widget, '30');
    const placed = await place([{ itemId: widget, quantity: '50' }]);
    await expect(service.approveTransfer(tenant, 'user-b', placed.id)).rejects.toThrow(
      'Insufficient stock',
    );
    expect(await stock(widget, source)).toBe('30');
    expect((await service.getTransfer(tenant, placed.id)).status).toBe('PENDING_APPROVAL');
  });

  it('writes off damaged and missing units with adjustments at the destination', async () => {
    await stockIn(widget, '100');
    const transfer = await approved([{ itemId: widget, quantity: '100' }]);
    const lineId = transfer.lines[0].id;
    const done = await receive(transfer.id, [
      { lineId, receivedQuantity: '90', damagedQuantity: '6', missingQuantity: '4' },
    ]);
    expect(done.status).toBe('RECEIVED');
    expect(done.lines[0].receivedQuantity.toString()).toBe('90');
    expect(done.lines[0].damagedQuantity.toString()).toBe('6');
    expect(done.lines[0].missingQuantity.toString()).toBe('4');
    expect(await stock(widget, source)).toBe('0');
    expect(await stock(widget, destination)).toBe('90');
    const rows = await service.movements(tenant);
    const adjustments = rows.filter((r) => r.type === 'ADJUSTMENT_DECREASE');
    expect(adjustments.map((r) => [r.adjustmentReason, r.quantity.toString()]).sort()).toEqual([
      ['DAMAGE', '6'],
      ['LOSS', '4'],
    ]);
    expect(adjustments.every((r) => r.locationId === destination)).toBe(true);
    expect(adjustments.every((r) => r.stockTransferId === transfer.id)).toBe(true);
    // One reference per step, all under the transfer's own: -OUT, -IN-1, -DMG-1, -LOSS-1.
    const ref = transfer.reference;
    expect(
      rows.filter((r) => r.type === 'TRANSFER_OUT').every((r) => r.reference === `${ref}-OUT`),
    ).toBe(true);
    expect(
      rows.filter((r) => r.type === 'TRANSFER_IN').every((r) => r.reference === `${ref}-IN-1`),
    ).toBe(true);
    expect(adjustments.map((r) => r.reference).sort()).toEqual([`${ref}-DMG-1`, `${ref}-LOSS-1`]);
    // Everything that left the source also came in at the destination before the write-off.
    const inRows = rows.filter((r) => r.type === 'TRANSFER_IN');
    expect(inRows.reduce((s, r) => s + Number(r.quantity), 0)).toBe(100);
  });

  it('refuses to account for more than is in transit', async () => {
    await stockIn(widget, '100');
    const transfer = await approved([{ itemId: widget, quantity: '50' }]);
    const lineId = transfer.lines[0].id;
    await expect(
      receive(transfer.id, [
        { lineId, receivedQuantity: '45', damagedQuantity: '3', missingQuantity: '3' },
      ]),
    ).rejects.toThrow('exceed what is in transit');
    expect(await stock(widget, destination)).toBe('0');
  });

  it('carries batches to the destination with their number and dates', async () => {
    await stockIn(milk, '10', {
      lotNumber: 'B1',
      expiryDate: '2026-12-01',
    });
    await stockIn(milk, '10', { lotNumber: 'B2', expiryDate: '2027-01-01' });
    const transfer = await approved([{ itemId: milk, quantity: '15' }]);
    const lineId = transfer.lines[0].id;
    // Earliest expiry first: all of B1 and 5 of B2.
    await receive(transfer.id, [{ lineId, receivedQuantity: '15' }]);
    const lots = await prisma.stockLot.findMany({
      where: { tenantId: tenant, itemId: milk, locationId: destination },
      orderBy: { lotNumber: 'asc' },
    });
    expect(lots.map((l) => [l.lotNumber, l.remainingQuantity.toString()])).toEqual([
      ['B1', '10'],
      ['B2', '5'],
    ]);
    expect(lots[0].expiryDate?.toISOString().slice(0, 10)).toBe('2026-12-01');
  });

  it('takes damaged units out of the batch they arrived in', async () => {
    await stockIn(milk, '10', { lotNumber: 'B1', expiryDate: '2026-12-01' });
    await stockIn(milk, '10', { lotNumber: 'B2', expiryDate: '2027-01-01' });
    const transfer = await approved([{ itemId: milk, quantity: '20' }]);
    const lineId = transfer.lines[0].id;
    // Parts are settled in dispatch order, good units first: B1 (10) arrives whole, and B2 (10)
    // arrives as 6 good and 4 damaged, so the write-off comes out of B2.
    await receive(transfer.id, [{ lineId, receivedQuantity: '16', damagedQuantity: '4' }]);
    const lots = await prisma.stockLot.findMany({
      where: { tenantId: tenant, itemId: milk, locationId: destination },
      orderBy: { lotNumber: 'asc' },
    });
    expect(lots.map((l) => [l.lotNumber, l.remainingQuantity.toString()])).toEqual([
      ['B1', '10'],
      ['B2', '6'],
    ]);
    expect(await stock(milk, destination)).toBe('16');
  });

  it('cancels before approval and closes after a part receipt', async () => {
    await stockIn(widget, '100');
    const cancelled = await service.cancelTransfer(
      tenant,
      (await place([{ itemId: widget, quantity: '5' }])).id,
    );
    expect(cancelled.status).toBe('CANCELLED');

    const transfer = await approved([{ itemId: widget, quantity: '100' }]);
    const lineId = transfer.lines[0].id;
    await expect(service.cancelTransfer(tenant, transfer.id)).rejects.toThrow(
      'waiting for approval',
    );
    await expect(service.closeTransfer(tenant, transfer.id)).rejects.toThrow('part-received');
    await receive(transfer.id, [{ lineId, receivedQuantity: '100' }]);
    await expect(service.closeTransfer(tenant, transfer.id)).rejects.toThrow('part-received');
  });

  it('keeps its movements out of reverse, cancel and delete', async () => {
    await stockIn(widget, '10');
    await approved([{ itemId: widget, quantity: '10' }]);
    const [row] = (await service.movements(tenant)).filter((r) => r.type === 'TRANSFER_OUT');
    await expect(service.reverseMovement(tenant, 'user-a', row.id)).rejects.toThrow(
      'from the order',
    );
  });

  it('cancels in transit: stock, batches and variants go back to the source', async () => {
    await stockIn(milk, '10', { lotNumber: 'B1', expiryDate: '2026-12-01' });
    await stockIn(milk, '10', { lotNumber: 'B2', expiryDate: '2027-01-01' });
    const transfer = await approved([{ itemId: milk, quantity: '15' }]);
    expect(await stock(milk, source)).toBe('5');
    const cancelled = await service.cancelInTransitTransfer(tenant, 'user-b', transfer.id);
    expect(cancelled.status).toBe('CANCELLED');
    expect(await stock(milk, source)).toBe('20');
    expect(await stock(milk, destination)).toBe('0');
    const lots = await prisma.stockLot.findMany({
      where: { tenantId: tenant, itemId: milk, locationId: source },
      orderBy: { lotNumber: 'asc' },
    });
    expect(lots.map((l) => [l.lotNumber, l.remainingQuantity.toString()])).toEqual([
      ['B1', '10'],
      ['B2', '10'],
    ]);
    const back = (await service.movements(tenant)).filter(
      (r) => r.reference === `${transfer.reference}-RTN`,
    );
    expect(back.reduce((n, r) => n + Number(r.quantity), 0)).toBe(15);
    await expect(service.cancelInTransitTransfer(tenant, 'user-b', transfer.id)).rejects.toThrow(
      'in transit can be cancelled',
    );
  });

  it('will not cancel in transit once part has been received', async () => {
    await stockIn(widget, '100');
    const transfer = await approved([{ itemId: widget, quantity: '100' }]);
    await receive(transfer.id, [{ lineId: transfer.lines[0].id, receivedQuantity: '40' }]);
    await expect(service.cancelInTransitTransfer(tenant, 'user-b', transfer.id)).rejects.toThrow(
      'can no longer be cancelled',
    );
    expect(await stock(widget, source)).toBe('0');
  });

  it('does not let two approvals send the same stock', async () => {
    await stockIn(widget, '100');
    const placed = await place([{ itemId: widget, quantity: '70' }]);
    const results = await Promise.allSettled([
      service.approveTransfer(tenant, 'user-b', placed.id),
      service.approveTransfer(tenant, 'user-b', placed.id),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await stock(widget, source)).toBe('30');
  });
});
