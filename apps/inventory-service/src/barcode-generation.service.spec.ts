import { ConflictException, NotFoundException } from '@nestjs/common';
import * as barcode from './barcode';
import { InventoryService } from './inventory.service';
import { PrismaService } from './prisma/prisma.service';

// No database: a stand-in client holds one item with two variants, one already barcoded.
function setup(item: { barcode: string | null } | null = { barcode: null }) {
  const variants = [
    { id: 'v1', itemId: 'i1', barcode: null as string | null },
    { id: 'v2', itemId: 'i1', barcode: '2000000000008' },
  ];
  const tx = {
    inventoryItem: {
      findFirst: jest.fn(({ where }: { where: { id?: string; barcode?: string } }) =>
        Promise.resolve(where.id ? (item ? { id: 'i1', ...item } : null) : null),
      ),
      update: jest.fn(({ data }: { data: { barcode: string } }) => {
        if (item) item.barcode = data.barcode;
        return Promise.resolve({});
      }),
    },
    itemVariant: {
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn(() => Promise.resolve(variants.filter((v) => !v.barcode))),
      update: jest.fn(
        ({
          where,
          data,
        }: {
          where: { tenantId_id: { id: string } };
          data: { barcode: string };
        }) => {
          const v = variants.find((x) => x.id === where.tenantId_id.id);
          if (v) v.barcode = data.barcode;
          return Promise.resolve({});
        },
      ),
    },
  };
  const prisma = { ...tx, $transaction: (fn: (t: typeof tx) => unknown) => fn(tx) };
  const service = new InventoryService(prisma as unknown as PrismaService);
  return { service, tx, variants };
}

describe('InventoryService.generateBarcodes', () => {
  afterEach(() => jest.restoreAllMocks());

  it('fills in only the barcodes that are missing', async () => {
    const { service, tx, variants } = setup();
    await service.generateBarcodes('t1', 'i1');
    expect(tx.inventoryItem.update).toHaveBeenCalledTimes(1);
    expect(tx.itemVariant.update).toHaveBeenCalledTimes(1);
    expect(variants[1].barcode).toBe('2000000000008');
    expect(barcode.isValidEan13(variants[0].barcode as string)).toBe(true);
  });

  it('leaves an item that already has a barcode alone', async () => {
    const { service, tx } = setup({ barcode: '2000000000008' });
    await service.generateBarcodes('t1', 'i1');
    expect(tx.inventoryItem.update).not.toHaveBeenCalled();
  });

  it('does not touch another company’s item', async () => {
    const { service, tx } = setup(null);
    await expect(service.generateBarcodes('t2', 'i1')).rejects.toBeInstanceOf(NotFoundException);
    expect(tx.itemVariant.update).not.toHaveBeenCalled();
  });

  it('skips a code that is already taken, then gives up after a bounded number of tries', async () => {
    const { service, tx } = setup();
    tx.itemVariant.findFirst.mockResolvedValue({ id: 'other' });
    const spy = jest.spyOn(barcode, 'generateEan13');
    await expect(service.generateBarcodes('t1', 'i1')).rejects.toBeInstanceOf(ConflictException);
    expect(spy.mock.calls.length).toBeLessThanOrEqual(10);
  });
});
