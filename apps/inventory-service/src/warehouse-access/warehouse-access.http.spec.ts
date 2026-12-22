import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createHash } from 'crypto';
import * as jwt from 'jsonwebtoken';
import { Server } from 'http';
import request from 'supertest';
import { AppModule } from '../app.module';
import { configureApplication } from '../app.setup';
import * as controllers from '../inventory.controller';
import { InventoryService } from '../inventory.service';
import { ApprovalCodeClient } from '../approval/approval-code.client';
import { PrismaService } from '../prisma/prisma.service';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const ID = '33333333-3333-4333-8333-333333333333';
const ITEM = '44444444-4444-4444-8444-444444444444';
const perm = (...names: string[]) => names.map((name) => `operations.inventory.${name}`);

describe('Warehouse limits', () => {
  let app: INestApplication<Server>;
  const secret = 'inventory-warehouse-test-only';
  const oldSecret = process.env.JWT_SECRET;
  /** What the signed-in user is assigned to, set by each test. */
  let staffOf: string[] = [];
  let managerOf: string[] = [];

  const ok = () => jest.fn().mockResolvedValue({ id: ID });
  const service = {
    listLocation: jest.fn(),
    updateLocation: ok(),
    createReason: ok(),
    submitMovementRequest: ok(),
    balances: jest.fn(),
    movements: jest.fn(),
    getPurchaseOrder: jest.fn(),
    receivePurchaseOrder: ok(),
    createSupplierPayment: ok(),
    listTransfers: jest.fn(),
    getTransfer: jest.fn(),
    createTransfer: ok(),
    approveTransfer: ok(),
    receiveTransfer: ok(),
    closeTransfer: ok(),
    movementRows: jest.fn(),
    correctMovement: ok(),
    getMovementRequest: jest.fn(),
    approveMovementRequest: ok(),
  };

  const proof = { challengeToken: 'a'.repeat(64), code: '123456' };

  function headers(permissions: string[]) {
    const token = jwt.sign({ sub: 'user-a', tenantId: 'tenant-a' }, secret);
    const raw = JSON.stringify(permissions);
    const hash = (value: string) => createHash('sha256').update(value).digest('hex');
    return {
      Authorization: 'Bearer ' + token,
      'x-user-permissions': raw,
      'x-gateway-auth-context': jwt.sign(
        {
          user: {
            id: 'user-a',
            tenantId: 'tenant-a',
            role: 'EMPLOYEE',
            email: 'a@example.test',
            tenantSlug: 'acme',
            tenantName: 'Acme',
            firstName: 'A',
            moduleConfig: { operations: true },
            featureConfig: {},
          },
          tokenHash: hash(token),
          permissionsHash: hash(raw),
        },
        secret,
        { issuer: 'workphelo-gateway', audience: 'inventory', expiresIn: 30 },
      ),
    };
  }
  const get = (path: string, permissions: string[]) =>
    request(app.getHttpServer())
      .get('/api/' + path)
      .set(headers(permissions));
  const post = (path: string, permissions: string[], body: object = {}) =>
    request(app.getHttpServer())
      .post('/api/' + path)
      .set(headers(permissions))
      .send(body);

  const stockIn = (locationId: string) => ({
    locationId,
    dateReceived: '2026-12-07',
    lines: [{ itemId: ITEM, quantity: '1', unitCost: '1' }],
  });

  beforeAll(async () => {
    process.env.JWT_SECRET = secret;
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue({
        stockLocation: {
          findMany: () => Promise.resolve(managerOf.map((id) => ({ id }))),
        },
        inventorySettings: { findUnique: () => Promise.resolve(null) },
        stockLocationStaff: {
          findMany: () => Promise.resolve(staffOf.map((locationId) => ({ locationId }))),
        },
      })
      .overrideProvider(InventoryService)
      .useValue(service)
      .overrideProvider(ApprovalCodeClient)
      // The code step has its own tests; here every code is accepted.
      .useValue({ verify: () => Promise.resolve({ ok: true }) })
      .compile();
    app = module.createNestApplication({ bodyParser: false, logger: false });
    configureApplication(app);
    await app.init();
  });
  afterAll(async () => {
    await app.close();
    if (oldSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = oldSecret;
  });
  beforeEach(() => {
    jest.clearAllMocks();
    staffOf = [A];
    managerOf = [];
    service.listLocation.mockResolvedValue([
      { id: A, itemCount: 3 },
      { id: B, itemCount: 7 },
    ]);
    service.balances.mockResolvedValue([{ locationId: A }, { locationId: B }]);
    service.getTransfer.mockResolvedValue({
      updatedAt: new Date(0),
      sourceLocationId: A,
      destinationLocationId: B,
    });
  });

  it('lets assigned staff receive stock only into their warehouse', async () => {
    const permissions = perm('stock-in:CREATE');
    await post('stock-movement-requests/stock-in', permissions, stockIn(A)).expect(201);
    await post('stock-movement-requests/stock-in', permissions, stockIn(B)).expect(403);
    expect(service.submitMovementRequest).toHaveBeenCalledTimes(1);
  });

  it('does not limit someone assigned to no warehouse', async () => {
    staffOf = [];
    await post('stock-movement-requests/stock-in', perm('stock-in:CREATE'), stockIn(B)).expect(201);
  });

  it('does not limit an inventory admin who is assigned', async () => {
    await post(
      'stock-movement-requests/stock-in',
      perm('stock-in:CREATE', 'admin:VIEW'),
      stockIn(B),
    ).expect(201);
  });

  it('gives a manager movements in their own warehouse without any role permission', async () => {
    staffOf = [];
    managerOf = [A];
    await post('stock-movement-requests/stock-in', [], stockIn(A)).expect(201);
    await post('stock-movement-requests/stock-in', [], stockIn(B)).expect(403);
  });

  it('keeps shared records view only for a manager', async () => {
    managerOf = [A];
    await post('adjustment-reasons', [], { name: 'New' }).expect(403);
    await post('items', [], {}).expect(403);
    expect(service.createReason).not.toHaveBeenCalled();
  });

  it('lets a manager edit their warehouse only, and not create one', async () => {
    managerOf = [A];
    const patch = (id: string) =>
      request(app.getHttpServer())
        .patch('/api/locations/' + id)
        .set(headers([]))
        .send({ name: 'Renamed' });
    await patch(A).expect(200);
    await patch(B).expect(403);
    await post('locations', [], { name: 'Another' }).expect(403);
  });

  it('shows every warehouse name but not what other warehouses hold', async () => {
    await get('locations', perm('locations:VIEW'))
      .expect(200)
      .expect([
        { id: A, itemCount: 3, accessible: true },
        { id: B, itemCount: 0, accessible: false },
      ]);
    await get('stock-balances', perm('items:VIEW'))
      .expect(200)
      .expect([{ locationId: A }]);
  });

  it('shows a transfer when either end is theirs, with both of its rows', async () => {
    service.movements.mockResolvedValue([
      { type: 'TRANSFER_OUT', locationId: A, transferId: 't' },
      { type: 'TRANSFER_IN', locationId: B, transferId: 't' },
      { type: 'TRANSFER_IN', locationId: B, transferId: 'other' },
    ]);
    const response = await get('stock-movements', perm('transfers:VIEW')).expect(200);
    expect(response.body).toHaveLength(2);
  });

  it('has the sending warehouse approve and the receiving warehouse receive', async () => {
    const permissions = perm('transfers:EDIT');
    await post(`transfers/${ID}/approve`, permissions, proof).expect(200);
    await post(`transfers/${ID}/close`, permissions).expect(403);
    staffOf = [B];
    await post(`transfers/${ID}/approve`, permissions, proof).expect(403);
    await post(`transfers/${ID}/close`, permissions).expect(200);
    expect(service.approveTransfer).toHaveBeenCalledTimes(1);
  });

  it('checks the receiving warehouse of a purchase order, and of every order being paid', async () => {
    service.getPurchaseOrder.mockResolvedValue({ locationId: B });
    await post(`purchase-orders/${ID}/approve`, perm('stock-in:EDIT'), proof).expect(403);
    await post('supplier-payments', perm('stock-in:CREATE'), {
      supplierId: ID,
      paymentDate: '2026-12-07',
      method: 'CASH',
      allocations: [{ purchaseOrderId: ID, amount: '5' }],
    }).expect(403);
    expect(service.createSupplierPayment).not.toHaveBeenCalled();
  });

  it('will not put a correction into another warehouse', async () => {
    service.movementRows.mockResolvedValue([{ type: 'STOCK_OUT', locationId: A }]);
    await post('stock-corrections/stock-in', perm('stock-out:EDIT'), {
      movementId: ID,
      state: 'CANCELLED',
      body: stockIn(B),
    }).expect(403);
    expect(service.correctMovement).not.toHaveBeenCalled();
  });

  it('will not approve a transfer asked for the old way', async () => {
    service.getMovementRequest.mockResolvedValue({
      kind: 'TRANSFER',
      payload: { sourceLocationId: A, destinationLocationId: B },
    });
    await post(`stock-movement-requests/${ID}/approve`, perm('transfers:EDIT'), proof).expect(410);
    expect(service.approveMovementRequest).not.toHaveBeenCalled();
  });

  // A new route must be added here, which forces a decision about warehouse limits.
  it('has a warehouse decision for every inventory route', () => {
    const shared = [
      'CategoriesController',
      'UnitsController',
      'ItemsController',
      'PartiesController',
      'SubcategoriesController',
      'VariantsController',
    ];
    const noWarehouse = [
      'LocationsController.create',
      'AdjustmentReasonsController.list',
      'SupplierPaymentsController.accountingOptions',
    ];
    const routes = (name: string) => {
      const prototype = (controllers as unknown as Record<string, { prototype: object }>)[name]
        .prototype as Record<string, unknown>;
      return Object.getOwnPropertyNames(prototype).filter(
        (method) =>
          method !== 'constructor' &&
          Reflect.getMetadata('path', prototype[method] as object) !== undefined,
      );
    };
    const undecided = Object.keys(controllers)
      .filter((name) => name.endsWith('Controller') && !shared.includes(name))
      .flatMap((name) => {
        const prototype = (controllers as unknown as Record<string, { prototype: object }>)[name]
          .prototype as Record<string, () => unknown>;
        return routes(name)
          .filter((method) => !noWarehouse.includes(`${name}.${method}`))
          .filter(
            (method) =>
              !/warehouse|instantTransferRemoved|directPostingRemoved|this\.require|this\.correct|canView/i.test(
                prototype[method].toString(),
              ),
          )
          .map((method) => `${name}.${method}`);
      });
    expect(undecided).toEqual([]);
  });
});
