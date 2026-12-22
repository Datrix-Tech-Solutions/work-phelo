import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Server } from 'http';
import { createHash } from 'crypto';
import * as jwt from 'jsonwebtoken';
import request from 'supertest';
import { AppModule } from './app.module';
import { configureApplication } from './app.setup';
import { PrismaService } from './prisma/prisma.service';
import { InventoryService } from './inventory.service';
import { ApprovalCodeClient } from './approval/approval-code.client';
import { StockOutPurpose } from '../prisma/generated/client';

const ADJUSTMENT_REASONS = [
  'DAMAGE',
  'LOSS',
  'THEFT',
  'PHYSICAL_COUNT_DIFFERENCE',
  'DATA_CORRECTION',
  'EXPIRED_GOODS',
  'COMPANY_SPECIFIC_REASON',
];

describe('Inventory HTTP authorization and validation', () => {
  let app: INestApplication<Server>;
  const secret = 'inventory-http-test-only';
  const oldSecret = process.env.JWT_SECRET;
  const id = '13301ca4-426d-4f48-bb44-f606d9698275';
  const service = {
    createCategory: jest.fn().mockResolvedValue({ id }),
    createUnit: jest.fn().mockResolvedValue({ id }),
    createLocation: jest.fn().mockResolvedValue({ id }),
    updateCategory: jest.fn().mockResolvedValue({ id }),
    updateUnit: jest.fn().mockResolvedValue({ id }),
    updateLocation: jest.fn().mockResolvedValue({ id }),
    createItem: jest.fn().mockResolvedValue({ id }),
    updateItem: jest.fn().mockResolvedValue({ id }),
    stockIn: jest.fn().mockResolvedValue({ movement: { id } }),
    stockOut: jest.fn().mockResolvedValue({ movement: { id } }),
    stockInBatch: jest.fn().mockResolvedValue({ batchId: id, results: [] }),
    stockOutBatch: jest.fn().mockResolvedValue({ batchId: id, results: [] }),
    transferBatch: jest.fn().mockResolvedValue({ batchId: id, results: [] }),
    adjustBatch: jest.fn().mockResolvedValue({ batchId: id, results: [] }),
    transfer: jest.fn().mockResolvedValue({ transferId: id }),
    movements: jest.fn().mockResolvedValue([]),
    adjust: jest.fn().mockResolvedValue({ movement: { id } }),
    balances: jest.fn().mockResolvedValue([]),
    variantBalances: jest.fn().mockResolvedValue([]),
    assignVariant: jest.fn().mockResolvedValue({ batchId: id }),
    listParties: jest.fn().mockResolvedValue([]),
    createParty: jest.fn().mockResolvedValue({ id }),
    updateParty: jest.fn().mockResolvedValue({ id }),
    listSubcategories: jest.fn().mockResolvedValue([]),
    createSubcategory: jest.fn().mockResolvedValue({ id }),
    updateSubcategory: jest.fn().mockResolvedValue({ id }),
    listVariants: jest.fn().mockResolvedValue([]),
    createVariant: jest.fn().mockResolvedValue({ id }),
    updateVariant: jest.fn().mockResolvedValue({ id }),
    listReasons: jest.fn().mockResolvedValue([]),
    createReason: jest.fn().mockResolvedValue({ id }),
    updateReason: jest.fn().mockResolvedValue({ id }),
    getPurchaseOrder: jest.fn(),
    approvePurchaseOrder: jest.fn(),
    getTransfer: jest.fn(),
    approveTransfer: jest.fn(),
    getMovementRequest: jest.fn(),
    submitMovementRequest: jest.fn().mockResolvedValue({ id }),
    approveMovementRequest: jest.fn(),
  };
  const codes = { start: jest.fn(), verify: jest.fn() };
  const inventorySettings = { findUnique: jest.fn(), upsert: jest.fn() };
  function headers(permission: string | string[], tenantId = 'tenant-a', enabled = true) {
    const token = jwt.sign({ sub: 'user-a', tenantId }, secret);
    const permissions = JSON.stringify(
      Array.isArray(permission) ? permission : permission ? [permission] : [],
    );
    const hash = (v: string) => createHash('sha256').update(v).digest('hex');
    return {
      Authorization: 'Bearer ' + token,
      'x-user-permissions': permissions,
      'x-gateway-auth-context': jwt.sign(
        {
          user: {
            id: 'user-a',
            tenantId,
            role: 'EMPLOYEE',
            email: 'a@example.test',
            tenantSlug: 'acme',
            tenantName: 'Acme',
            firstName: 'A',
            moduleConfig: { operations: enabled },
            featureConfig: {},
          },
          tokenHash: hash(token),
          permissionsHash: hash(permissions),
        },
        secret,
        { issuer: 'workphelo-gateway', audience: 'inventory', expiresIn: 30 },
      ),
    };
  }
  beforeAll(async () => {
    process.env.JWT_SECRET = secret;
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      // Nobody is assigned to a warehouse here, so nothing is limited.
      .useValue({
        stockLocation: { findMany: () => Promise.resolve([]) },
        stockLocationStaff: { findMany: () => Promise.resolve([]) },
        inventorySettings,
      })
      .overrideProvider(InventoryService)
      .useValue(service)
      .overrideProvider(ApprovalCodeClient)
      .useValue(codes)
      .compile();
    app = module.createNestApplication({ bodyParser: false, logger: false });
    configureApplication(app);
    await app.listen(0, '127.0.0.1');
  });
  afterAll(async () => {
    await app.close();
    if (oldSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = oldSecret;
  });
  beforeEach(() => jest.clearAllMocks());
  it('documents all item and receipt request fields in OpenAPI', () => {
    const document = SwaggerModule.createDocument(app, new DocumentBuilder().build());
    const itemSchema = document.components?.schemas?.ItemDto;
    expect(itemSchema).toHaveProperty('properties.sku');
    expect(itemSchema).toHaveProperty('properties.categoryId');
    expect(itemSchema).toHaveProperty('properties.unitOfMeasureId');
    expect(itemSchema).toHaveProperty('properties.reorderLevel');
    expect(itemSchema).toHaveProperty('properties.sellingPrice');
    expect(document.components?.schemas?.StockInBatchDto).toHaveProperty('properties.dateReceived');
  });

  it.each([
    'categories',
    'units',
    'locations',
    'items',
    'stock-movement-requests/stock-in',
    'stock-movement-requests/stock-out',
    'stock-transfers',
  ])('denies unauthenticated %s', async (route) => {
    await request(app.getHttpServer())
      .post('/api/' + route)
      .send({})
      .expect(401);
  });
  it.each([
    'categories',
    'units',
    'locations',
    'items',
    'stock-movement-requests/stock-in',
    'stock-movement-requests/stock-out',
    'stock-transfers',
  ])('denies missing %s permission', async (route) => {
    await request(app.getHttpServer())
      .post('/api/' + route)
      .set(headers(''))
      .send({})
      .expect(403);
  });
  it('enforces Operations entitlement even with a correct grant', async () => {
    await request(app.getHttpServer())
      .post('/api/categories')
      .set(headers('operations.inventory.categories:CREATE', 'tenant-a', false))
      .send({ name: 'Office' })
      .expect(403);
  });
  it.each(['categories', 'units', 'locations'])(
    'accepts authorized %s and derives tenant only from context',
    async (route) => {
      const data =
        route === 'locations' ? { name: ' Main ', type: 'WAREHOUSE' } : { name: ' Main ' };
      await request(app.getHttpServer())
        .post('/api/' + route)
        .set(headers('operations.inventory.' + route + ':CREATE', 'tenant-b'))
        .send(data)
        .expect(201);
      const mock =
        route === 'categories'
          ? service.createCategory
          : route === 'units'
            ? service.createUnit
            : service.createLocation;
      expect(mock).toHaveBeenCalledWith('tenant-b', expect.objectContaining({ name: 'Main' }));
      await request(app.getHttpServer())
        .post('/api/' + route)
        .set(headers('operations.inventory.' + route + ':CREATE'))
        .send({ ...data, tenantId: 'spoofed' })
        .expect(400);
    },
  );
  it.each(['', '   ', null])('rejects empty/null name %p', async (name) => {
    await request(app.getHttpServer())
      .post('/api/categories')
      .set(headers('operations.inventory.categories:CREATE'))
      .send({ name })
      .expect(400);
  });
  it('rejects unsupported location type', async () => {
    await request(app.getHttpServer())
      .post('/api/locations')
      .set(headers('operations.inventory.locations:CREATE'))
      .send({ name: 'Main', type: 'BIN' })
      .expect(400);
  });
  const item = { name: 'Paper', sku: 'P-1', categoryId: id, unitOfMeasureId: id };
  it.each(['name', 'sku', 'categoryId', 'unitOfMeasureId'])('requires item %s', async (field) => {
    const data: Record<string, unknown> = { ...item };
    delete data[field];
    await request(app.getHttpServer())
      .post('/api/items')
      .set(headers('operations.inventory.items:CREATE'))
      .send(data)
      .expect(400);
  });
  it.each(['costPrice', 'sellingPrice', 'reorderLevel'])('rejects negative %s', async (field) => {
    await request(app.getHttpServer())
      .post('/api/items')
      .set(headers('operations.inventory.items:CREATE'))
      .send({ ...item, [field]: '-0.01' })
      .expect(400);
  });
  it('accepts item values and ACTIVE/INACTIVE updates but rejects null required fields', async () => {
    await request(app.getHttpServer())
      .post('/api/items')
      .set(headers('operations.inventory.items:CREATE'))
      .send({ ...item, costPrice: 0, sellingPrice: '1.2345', reorderLevel: '0' })
      .expect(201);
    for (const status of ['ACTIVE', 'INACTIVE']) {
      await request(app.getHttpServer())
        .patch('/api/items/' + id)
        .set(headers('operations.inventory.items:EDIT'))
        .send({ status })
        .expect(200);
    }
    for (const data of [
      { status: 'DELETED' },
      { sku: null },
      { name: null },
      { categoryId: null },
    ]) {
      await request(app.getHttpServer())
        .patch('/api/items/' + id)
        .set(headers('operations.inventory.items:EDIT'))
        .send(data)
        .expect(400);
    }
  });
  /** One item's fields, as the one-line request the service takes. */
  const asRequest = ({ itemId, quantity, unitCost, ...header }: Record<string, unknown>) => ({
    ...header,
    lines: [{ itemId, quantity, ...(unitCost === undefined ? {} : { unitCost }) }],
  });
  const receipt = { itemId: id, locationId: id, quantity: '1', dateReceived: '2026-11-02' };
  it.each(['0', '0.0000', '-1', '1.00001', '100000000000000'])(
    'rejects quantity %s',
    async (quantity) => {
      await request(app.getHttpServer())
        .post('/api/stock-movement-requests/stock-in')
        .set(headers('operations.inventory.stock-in:CREATE'))
        .send(asRequest({ ...receipt, quantity }))
        .expect(400);
    },
  );
  it.each([
    { dateReceived: undefined },
    { dateReceived: 'invalid' },
    { dateReceived: '2026-02-30' },
    { unitCost: '-1' },
    { unitOfMeasureId: id },
  ])('rejects invalid receipt %j', async (extra) => {
    await request(app.getHttpServer())
      .post('/api/stock-movement-requests/stock-in')
      .set(headers('operations.inventory.stock-in:CREATE'))
      .send(asRequest({ ...receipt, ...extra }))
      .expect(400);
  });
  it('passes only trusted creator/tenant and valid exact-decimal receipt fields', async () => {
    await request(app.getHttpServer())
      .post('/api/stock-movement-requests/stock-in')
      .set(headers('operations.inventory.stock-in:CREATE'))
      .send(asRequest({ ...receipt, quantity: 1.25, unitCost: '0.1' }))
      .expect(201);
    expect(service.submitMovementRequest).toHaveBeenCalledWith(
      'tenant-a',
      'user-a',
      'STOCK_IN',
      expect.objectContaining({
        lines: [expect.objectContaining({ quantity: '1.25', unitCost: '0.1' })],
      }),
    );
  });

  it.each([
    ['categories', { name: 'Office', description: 'Supplies', icon: 'box', status: 'INACTIVE' }],
    ['units', { name: 'Each', symbol: 'ea', description: 'Individual', status: 'ACTIVE' }],
    ['locations', { name: 'Main', code: ' main ', address: 'Accra', status: 'ACTIVE' }],
  ])('accepts %s settings for create and PATCH', async (resource, payload) => {
    await request(app.getHttpServer())
      .post('/api/' + resource)
      .set(headers(`operations.inventory.${resource}:CREATE`, 'tenant-b'))
      .send(payload)
      .expect(201);
    await request(app.getHttpServer())
      .patch('/api/' + resource + '/' + id)
      .set(headers(`operations.inventory.${resource}:EDIT`, 'tenant-b'))
      .send(payload)
      .expect(200);
    if (resource === 'locations') {
      expect(service.createLocation).toHaveBeenCalledWith(
        'tenant-b',
        expect.objectContaining({ code: 'MAIN' }),
      );
      expect(service.updateLocation).toHaveBeenCalledWith(
        'tenant-b',
        id,
        expect.objectContaining({ code: 'MAIN' }),
      );
    }
  });
  it.each(['categories', 'units', 'locations'])(
    'preserves legacy name-only %s payloads',
    async (resource) => {
      await request(app.getHttpServer())
        .post('/api/' + resource)
        .set(headers(`operations.inventory.${resource}:CREATE`))
        .send({ name: 'Legacy' })
        .expect(201);
    },
  );
  it.each<[string, Record<string, unknown>]>([
    ['categories', { icon: 'x'.repeat(101) }],
    ['categories', { description: 'x'.repeat(4001) }],
    ['units', { symbol: '' }],
    ['units', { symbol: ' ' }],
    ['units', { symbol: null }],
    ['units', { symbol: 'x'.repeat(11) }],
    ['locations', { code: '' }],
    ['locations', { code: null }],
    ['locations', { code: 'x'.repeat(51) }],
    ['locations', { type: null }],
    ['locations', { type: 'INVALID' }],
    ['locations', { address: 'x'.repeat(4001) }],
    ...['categories', 'units', 'locations'].flatMap<[string, Record<string, unknown>]>(
      (resource) => [
        [resource, { status: null }],
        [resource, { status: 'INVALID' }],
        [resource, { itemCount: 5 }],
        [resource, { tenantId: 'spoofed' }],
        [resource, { createdAt: '2026-11-03' }],
        [resource, { updatedAt: '2026-11-03' }],
      ],
    ),
    ['locations', { stockValue: 100 }],
  ])('rejects invalid/server-owned %s setting fields %j', async (resource, extra) => {
    for (const method of ['post', 'patch'] as const) {
      await request(app.getHttpServer())
        [method]('/api/' + String(resource) + (method === 'patch' ? '/' + id : ''))
        .set(
          headers(
            `operations.inventory.${String(resource)}:${method === 'patch' ? 'EDIT' : 'CREATE'}`,
          ),
        )
        .send({ name: 'Config', ...(extra as object) })
        .expect(400);
    }
  });

  const adjustment = {
    itemId: id,
    locationId: id,
    quantity: '1',
    date: '2026-11-03',
    type: 'INCREASE',
    reason: 'DATA_CORRECTION',
  };
  it('requires authentication, CREATE permission and Operations for adjustments', async () => {
    await request(app.getHttpServer())
      .post('/api/stock-movement-requests/adjustment')
      .send(asRequest(adjustment))
      .expect(401);
    await request(app.getHttpServer())
      .post('/api/stock-movement-requests/adjustment')
      .set(headers(''))
      .send(asRequest(adjustment))
      .expect(403);
    await request(app.getHttpServer())
      .post('/api/stock-movement-requests/adjustment')
      .set(headers('operations.inventory.adjustments:CREATE', 'tenant-a', false))
      .send(asRequest(adjustment))
      .expect(403);
    expect(service.submitMovementRequest).not.toHaveBeenCalled();
  });
  it.each(ADJUSTMENT_REASONS)('accepts adjustment reason %s', async (reason) => {
    for (const type of ['INCREASE', 'DECREASE']) {
      await request(app.getHttpServer())
        .post('/api/stock-movement-requests/adjustment')
        .set(headers('operations.inventory.adjustments:CREATE', 'tenant-b'))
        .send(asRequest({ ...adjustment, type, reason }))
        .expect(201);
      expect(service.submitMovementRequest).toHaveBeenLastCalledWith(
        'tenant-b',
        'user-a',
        'ADJUSTMENT',
        expect.objectContaining({ type, reason }),
      );
    }
  });
  it.each([
    { reason: undefined },
    { reason: null },
    { reason: '' },
    { reason: 'X'.repeat(101) },
    { type: undefined },
    { type: 'STOCK_IN' },
    { type: null },
    { quantity: '0' },
    { quantity: '-1' },
    { quantity: '1.00001' },
    { date: undefined },
    { date: '2026-02-30' },
    { unitOfMeasureId: id },
    { unitCost: '1' },
    { tenantId: 'spoof' },
    { createdBy: 'spoof' },
  ])('rejects invalid adjustment payload %j', async (extra) => {
    await request(app.getHttpServer())
      .post('/api/stock-movement-requests/adjustment')
      .set(headers('operations.inventory.adjustments:CREATE'))
      .send(asRequest({ ...adjustment, ...extra }))
      .expect(400);
    expect(service.submitMovementRequest).not.toHaveBeenCalled();
  });
  it('requires items VIEW for balance reporting and validates status', async () => {
    await request(app.getHttpServer()).get('/api/stock-balances').set(headers('')).expect(403);
    for (const status of ['LOW_STOCK', 'OUT_OF_STOCK']) {
      await request(app.getHttpServer())
        .get('/api/stock-balances?status=' + status)
        .set(headers('operations.inventory.items:VIEW', 'tenant-b'))
        .expect(200);
      expect(service.balances).toHaveBeenLastCalledWith('tenant-b', status);
    }
    await request(app.getHttpServer())
      .get('/api/stock-balances')
      .set(headers('operations.inventory.items:VIEW'))
      .expect(200);
    expect(service.balances).toHaveBeenLastCalledWith('tenant-a', undefined);
    service.balances.mockClear();
    await request(app.getHttpServer())
      .get('/api/stock-balances?status=INVALID')
      .set(headers('operations.inventory.items:VIEW'))
      .expect(400);
    expect(service.balances).not.toHaveBeenCalled();
  });
  it('includes only adjustment history with adjustments VIEW, not CREATE', async () => {
    await request(app.getHttpServer())
      .get('/api/stock-movements')
      .set(headers('operations.inventory.adjustments:VIEW'))
      .expect(200);
    expect(service.movements).toHaveBeenCalledWith('tenant-a', [
      'ADJUSTMENT_INCREASE',
      'ADJUSTMENT_DECREASE',
    ]);
    service.movements.mockClear();
    await request(app.getHttpServer())
      .get('/api/stock-movements')
      .set(headers('operations.inventory.adjustments:CREATE'))
      .expect(403);
    expect(service.movements).not.toHaveBeenCalled();
  });

  const issue = {
    itemId: id,
    locationId: id,
    quantity: '1.25',
    date: '2026-11-02',
    purpose: 'INTERNAL_USE',
  };
  const transfer = {
    itemId: id,
    sourceLocationId: id,
    destinationLocationId: 'f908c2a8-686e-4902-91fd-67d8839bca19',
    quantity: '1.25',
    date: '2026-11-02',
  };
  it.each(Object.values(StockOutPurpose))(
    'accepts purpose %s and trusted tenant/creator',
    async (purpose) => {
      await request(app.getHttpServer())
        .post('/api/stock-movement-requests/stock-out')
        .set(headers('operations.inventory.stock-out:CREATE', 'tenant-b'))
        .send(
          asRequest({
            ...issue,
            purpose,
            recipient: 'Team',
            reference: 'ISSUE-1',
            notes: 'Approved use',
          }),
        )
        .expect(201);
      expect(service.submitMovementRequest).toHaveBeenCalledWith(
        'tenant-b',
        'user-a',
        'STOCK_OUT',
        expect.objectContaining({ purpose, recipient: 'Team' }),
      );
    },
  );
  it.each([undefined, null, ''])('requires Stock Out purpose %p', async (purpose) => {
    await request(app.getHttpServer())
      .post('/api/stock-movement-requests/stock-out')
      .set(headers('operations.inventory.stock-out:CREATE'))
      .send(asRequest({ ...issue, purpose }))
      .expect(400);
    expect(service.submitMovementRequest).not.toHaveBeenCalled();
  });
  it.each(['stock-transfers', 'stock-transfer-batches', 'stock-movement-requests/transfer'])(
    'no longer moves stock between warehouses in one step through %s',
    async (route) => {
      await request(app.getHttpServer())
        .post('/api/' + route)
        .set(headers('operations.inventory.transfers:CREATE'))
        .send(transfer)
        .expect(410);
      expect(service.transfer).not.toHaveBeenCalled();
      expect(service.transferBatch).not.toHaveBeenCalled();
    },
  );
  it.each([
    'stock-in',
    'stock-in-batches',
    'stock-out',
    'stock-out-batches',
    'stock-adjustments',
    'stock-adjustment-batches',
  ])('no longer changes stock without an approval through %s', async (route) => {
    await request(app.getHttpServer())
      .post('/api/' + route)
      .set(
        headers(
          ['stock-in', 'stock-out', 'adjustments'].map(
            (area) => `operations.inventory.${area}:CREATE`,
          ),
        ),
      )
      .send({})
      .expect(410);
    for (const method of ['stockIn', 'stockInBatch', 'stockOut', 'stockOutBatch'] as const) {
      expect(service[method]).not.toHaveBeenCalled();
    }
    expect(service.adjust).not.toHaveBeenCalled();
    expect(service.adjustBatch).not.toHaveBeenCalled();
  });
  it.each(['stock-movement-requests/stock-out', 'stock-transfers'])(
    'denies disabled Operations on %s',
    async (route) => {
      const resource = route === 'stock-transfers' ? 'transfers' : 'stock-out';
      await request(app.getHttpServer())
        .post('/api/' + route)
        .set(headers('operations.inventory.' + resource + ':CREATE', 'tenant-a', false))
        .send(route === 'stock-transfers' ? transfer : asRequest(issue))
        .expect(403);
    },
  );
  it.each(['0', '-1', '1.00001'])('rejects invalid issue quantity %s', async (quantity) => {
    await request(app.getHttpServer())
      .post('/api/stock-movement-requests/stock-out')
      .set(headers('operations.inventory.stock-out:CREATE'))
      .send(asRequest({ ...issue, quantity }))
      .expect(400);
  });
  it.each([
    { date: undefined },
    { date: '2026-02-30' },
    { unitOfMeasureId: id },
    { tenantId: 'spoofed' },
    { createdBy: 'spoofed' },
    { unitCost: '2' },
  ])('rejects invalid or caller-owned issue fields %j', async (extra) => {
    await request(app.getHttpServer())
      .post('/api/stock-movement-requests/stock-out')
      .set(headers('operations.inventory.stock-out:CREATE'))
      .send(asRequest({ ...issue, ...extra }))
      .expect(400);
  });
  it.each([
    ['stock-in', ['STOCK_IN']],
    ['stock-out', ['STOCK_OUT']],
    ['transfers', ['TRANSFER_OUT', 'TRANSFER_IN']],
  ])('restricts shared history to the %s VIEW grant', async (resource, types) => {
    await request(app.getHttpServer())
      .get('/api/stock-movements')
      .set(headers('operations.inventory.' + String(resource) + ':VIEW'))
      .expect(200);
    expect(service.movements).toHaveBeenCalledWith('tenant-a', types);
  });
  it('allows combined history grants but never treats CREATE as VIEW', async () => {
    await request(app.getHttpServer())
      .get('/api/stock-movements')
      .set(
        headers([
          'operations.inventory.stock-in:VIEW',
          'operations.inventory.stock-out:VIEW',
          'operations.inventory.transfers:VIEW',
        ]),
      )
      .expect(200);
    expect(service.movements).toHaveBeenCalledWith('tenant-a', [
      'STOCK_IN',
      'STOCK_OUT',
      'TRANSFER_OUT',
      'TRANSFER_IN',
    ]);
    service.movements.mockClear();
    await request(app.getHttpServer())
      .get('/api/stock-movements')
      .set(headers('operations.inventory.stock-out:CREATE'))
      .expect(403);
    expect(service.movements).not.toHaveBeenCalled();
  });

  describe('batches', () => {
    const lines = [
      { itemId: id, quantity: '1' },
      { itemId: id, quantity: '2.5' },
    ];
    const batches = [
      {
        route: 'stock-movement-requests/stock-in',
        permission: 'operations.inventory.stock-in:CREATE',
        kind: 'STOCK_IN',
        body: {
          locationId: id,
          dateReceived: '2026-11-04',
          lines: [{ ...lines[0], unitCost: '3.5' }, lines[1]],
        },
      },
      {
        route: 'stock-movement-requests/stock-out',
        permission: 'operations.inventory.stock-out:CREATE',
        kind: 'STOCK_OUT',
        body: { locationId: id, date: '2026-11-04', purpose: StockOutPurpose.SALE, lines },
      },
      {
        route: 'stock-movement-requests/adjustment',
        permission: 'operations.inventory.adjustments:CREATE',
        kind: 'ADJUSTMENT',
        body: {
          locationId: id,
          type: 'DECREASE',
          reason: 'DAMAGE',
          date: '2026-11-04',
          lines,
        },
      },
    ];

    it.each(batches)(
      'requires authentication, CREATE permission and Operations on $route',
      async ({ route, permission, body }) => {
        await request(app.getHttpServer())
          .post('/api/' + route)
          .send(body)
          .expect(401);
        await request(app.getHttpServer())
          .post('/api/' + route)
          .set(headers(''))
          .send(body)
          .expect(403);
        await request(app.getHttpServer())
          .post('/api/' + route)
          .set(headers(permission, 'tenant-a', false))
          .send(body)
          .expect(403);
        expect(service.submitMovementRequest).not.toHaveBeenCalled();
      },
    );

    it.each(batches)(
      'accepts a valid batch on $route',
      async ({ route, permission, kind, body }) => {
        await request(app.getHttpServer())
          .post('/api/' + route)
          .set(headers(permission, 'tenant-b'))
          .send(body)
          .expect(201);
        expect(service.submitMovementRequest).toHaveBeenCalledWith(
          'tenant-b',
          'user-a',
          kind,
          expect.objectContaining({ lines: expect.any(Array) as unknown[] }),
        );
        const [, , , sent] = service.submitMovementRequest.mock.calls[0] as [
          string,
          string,
          string,
          { lines: { itemId: string }[] },
        ];
        expect(sent.lines).toHaveLength(body.lines.length);
        expect(sent.lines.every((l) => l.itemId === id)).toBe(true);
      },
    );

    it.each(batches)('rejects an invalid batch on $route', async ({ route, permission, body }) => {
      const bad: Record<string, unknown>[] = [
        { ...body, lines: [] },
        { ...body, lines: undefined },
        { ...body, lines: 'nope' },
        { ...body, lines: Array.from({ length: 101 }, () => ({ itemId: id, quantity: '1' })) },
        { ...body, lines: [{ itemId: id, quantity: '0' }] },
        { ...body, lines: [{ itemId: id, quantity: '-1' }] },
        { ...body, lines: [{ itemId: id, quantity: '1.00001' }] },
        { ...body, lines: [{ quantity: '1' }] },
        { ...body, lines: [{ itemId: 'not-a-uuid', quantity: '1' }] },
        { ...body, lines: [{ itemId: id, quantity: '1', tenantId: 'spoof' }] },
        { ...body, lines: [{ itemId: id, quantity: '1', batchId: 'spoof' }] },
        { ...body, itemId: id },
        { ...body, quantity: '1' },
        { ...body, batchId: 'spoof' },
        { ...body, tenantId: 'spoof' },
      ];
      for (const payload of bad) {
        await request(app.getHttpServer())
          .post('/api/' + route)
          .set(headers(permission))
          .send(payload)
          .expect(400);
      }
      expect(service.submitMovementRequest).not.toHaveBeenCalled();
    });

    it('allows a unit cost on stock-in batch lines only', async () => {
      const line = { itemId: id, quantity: '1', unitCost: '2' };
      await request(app.getHttpServer())
        .post('/api/stock-movement-requests/stock-out')
        .set(headers('operations.inventory.stock-out:CREATE'))
        .send({ ...batches[1].body, lines: [line] })
        .expect(400);
    });
  });

  describe('customers, suppliers, subcategories, variants and adjustment reasons', () => {
    it('lists parties for people who can receive or issue stock, filtered by kind', async () => {
      await request(app.getHttpServer()).get('/api/parties').expect(401);
      await request(app.getHttpServer()).get('/api/parties').set(headers('')).expect(403);
      await request(app.getHttpServer())
        .get('/api/parties?kind=SUPPLIER')
        .set(headers('operations.inventory.stock-in:CREATE', 'tenant-b'))
        .expect(200);
      expect(service.listParties).toHaveBeenLastCalledWith('tenant-b', 'SUPPLIER');
      await request(app.getHttpServer())
        .get('/api/parties?kind=OTHER')
        .set(headers('operations.inventory.parties:VIEW'))
        .expect(400);
    });
    it('creates a party with a kind and rejects a missing name or kind', async () => {
      const body = { kind: 'CUSTOMER', name: ' Acme ', email: 'a@acme.test' };
      await request(app.getHttpServer())
        .post('/api/parties')
        .set(headers('operations.inventory.stock-in:CREATE'))
        .send(body)
        .expect(403);
      await request(app.getHttpServer())
        .post('/api/parties')
        .set(headers('operations.inventory.parties:CREATE', 'tenant-b'))
        .send(body)
        .expect(201);
      expect(service.createParty).toHaveBeenLastCalledWith(
        'tenant-b',
        expect.objectContaining({ kind: 'CUSTOMER', name: 'Acme' }),
      );
      for (const bad of [{ name: 'x' }, { kind: 'CUSTOMER' }, { kind: 'BOTH', name: 'x' }]) {
        await request(app.getHttpServer())
          .post('/api/parties')
          .set(headers('operations.inventory.parties:CREATE'))
          .send(bad)
          .expect(400);
      }
    });
    it('does not let a party change kind', async () => {
      await request(app.getHttpServer())
        .patch('/api/parties/' + id)
        .set(headers('operations.inventory.parties:EDIT'))
        .send({ kind: 'SUPPLIER' })
        .expect(400);
    });
    it('manages subcategories under category permissions', async () => {
      await request(app.getHttpServer())
        .post('/api/subcategories')
        .set(headers('operations.inventory.items:VIEW'))
        .send({ categoryId: id, name: 'Laptops' })
        .expect(403);
      await request(app.getHttpServer())
        .post('/api/subcategories')
        .set(headers('operations.inventory.categories:CREATE', 'tenant-b'))
        .send({ categoryId: id, name: 'Laptops' })
        .expect(201);
      expect(service.createSubcategory).toHaveBeenLastCalledWith(
        'tenant-b',
        expect.objectContaining({ categoryId: id, name: 'Laptops' }),
      );
      await request(app.getHttpServer())
        .post('/api/subcategories')
        .set(headers('operations.inventory.categories:CREATE'))
        .send({ name: 'No category' })
        .expect(400);
      await request(app.getHttpServer())
        .get('/api/subcategories?categoryId=' + id)
        .set(headers('operations.inventory.items:VIEW', 'tenant-b'))
        .expect(200);
      expect(service.listSubcategories).toHaveBeenLastCalledWith('tenant-b', id);
    });
    it('manages item variants under item permissions', async () => {
      await request(app.getHttpServer())
        .post('/api/variants')
        .set(headers('operations.inventory.items:VIEW'))
        .send({ itemId: id, name: 'Red' })
        .expect(403);
      await request(app.getHttpServer())
        .post('/api/variants')
        .set(headers('operations.inventory.items:CREATE', 'tenant-b'))
        .send({ itemId: id, name: 'Red' })
        .expect(201);
      expect(service.createVariant).toHaveBeenLastCalledWith(
        'tenant-b',
        expect.objectContaining({ itemId: id, name: 'Red' }),
      );
      await request(app.getHttpServer())
        .post('/api/variants')
        .set(headers('operations.inventory.items:CREATE'))
        .send({ name: 'Red' })
        .expect(400);
      await request(app.getHttpServer())
        .get('/api/variant-balances')
        .set(headers('operations.inventory.items:VIEW', 'tenant-b'))
        .expect(200);
      expect(service.variantBalances).toHaveBeenLastCalledWith('tenant-b');
      const assign = { itemId: id, locationId: id, quantity: '2', variant: 'Red' };
      await request(app.getHttpServer())
        .post('/api/variant-balances/assign')
        .set(headers('operations.inventory.items:VIEW', 'tenant-b'))
        .send(assign)
        .expect(403);
      await request(app.getHttpServer())
        .post('/api/variant-balances/assign')
        .set(headers('operations.inventory.adjustments:CREATE', 'tenant-b'))
        .send({ ...assign, variant: '' })
        .expect(400);
      await request(app.getHttpServer())
        .post('/api/variant-balances/assign')
        .set(headers('operations.inventory.adjustments:CREATE', 'tenant-b'))
        .send(assign)
        .expect(201);
    });
    it('accepts a variant name on stock lines and rejects an empty or oversized one', async () => {
      const body = {
        locationId: id,
        dateReceived: '2026-11-05',
        lines: [{ itemId: id, quantity: '2', variant: 'Red' }],
      };
      await request(app.getHttpServer())
        .post('/api/stock-movement-requests/stock-in')
        .set(headers('operations.inventory.stock-in:CREATE', 'tenant-b'))
        .send(body)
        .expect(201);
      expect(service.submitMovementRequest).toHaveBeenLastCalledWith(
        'tenant-b',
        'user-a',
        'STOCK_IN',
        expect.objectContaining({
          lines: [expect.objectContaining({ itemId: id, variant: 'Red' })],
        }),
      );
      for (const variant of ['', 'V'.repeat(101)]) {
        await request(app.getHttpServer())
          .post('/api/stock-movement-requests/stock-in')
          .set(headers('operations.inventory.stock-in:CREATE'))
          .send({ ...body, lines: [{ itemId: id, quantity: '2', variant }] })
          .expect(400);
      }
    });
    it('manages adjustment reasons under adjustment permissions', async () => {
      await request(app.getHttpServer()).get('/api/adjustment-reasons').expect(401);
      await request(app.getHttpServer())
        .get('/api/adjustment-reasons')
        .set(headers('operations.inventory.adjustments:CREATE', 'tenant-b'))
        .expect(200);
      expect(service.listReasons).toHaveBeenLastCalledWith('tenant-b');
      await request(app.getHttpServer())
        .post('/api/adjustment-reasons')
        .set(headers('operations.inventory.adjustments:VIEW'))
        .send({ name: 'Water damage' })
        .expect(403);
      await request(app.getHttpServer())
        .post('/api/adjustment-reasons')
        .set(headers('operations.inventory.adjustments:CREATE', 'tenant-b'))
        .send({ name: 'Water damage' })
        .expect(201);
      expect(service.createReason).toHaveBeenLastCalledWith(
        'tenant-b',
        expect.objectContaining({ name: 'Water damage' }),
      );
      await request(app.getHttpServer())
        .post('/api/adjustment-reasons')
        .set(headers('operations.inventory.adjustments:CREATE'))
        .send({ name: '' })
        .expect(400);
    });
  });

  describe.each([
    {
      route: 'purchase-orders',
      permission: 'operations.inventory.stock-in:EDIT',
      action: 'PURCHASE_ORDER',
      find: 'getPurchaseOrder',
      approve: 'approvePurchaseOrder',
      record: { locationId: id, reference: 'PO-1', updatedAt: new Date(0) },
    },
    {
      route: 'transfers',
      permission: 'operations.inventory.transfers:EDIT',
      action: 'TRANSFER',
      find: 'getTransfer',
      approve: 'approveTransfer',
      record: { sourceLocationId: id, reference: 'TR-1', updatedAt: new Date(0) },
    },
    {
      route: 'stock-movement-requests',
      permission: 'operations.inventory.stock-in:EDIT',
      action: 'STOCK_MOVEMENT',
      find: 'getMovementRequest',
      approve: 'approveMovementRequest',
      record: { kind: 'STOCK_IN', payload: { locationId: id }, createdAt: new Date(0) },
    },
  ] as const)('approving $route', ({ route, permission, action, find, approve, record }) => {
    const proof = { challengeToken: 'a'.repeat(64), code: '123456' };
    const post = (path: string, body: object, held: string = permission) =>
      request(app.getHttpServer())
        .post(`/api/${route}/${id}/${path}`)
        .set(headers(held))
        .send(body);

    beforeEach(() => {
      service[find].mockResolvedValue(record);
      service[approve].mockResolvedValue({ id });
    });

    it('is refused without a code', async () => {
      await post('approve', {}).expect(422);
      expect(service[approve]).not.toHaveBeenCalled();
    });

    it('is refused with a wrong code', async () => {
      codes.verify.mockResolvedValue({ ok: false, reason: 'WRONG_CODE', attemptsLeft: 4 });
      await post('approve', proof).expect(422);
      expect(service[approve]).not.toHaveBeenCalled();
    });

    it('goes through once the code is accepted for this record', async () => {
      codes.verify.mockResolvedValue({ ok: true });
      await post('approve', proof).expect(200);
      expect(codes.verify).toHaveBeenCalledWith(
        'tenant-a',
        expect.objectContaining({ userId: 'user-a', action, subjectId: id, ...proof }),
      );
      expect(service[approve]).toHaveBeenCalled();
    });

    it('sends a code only to someone who may approve', async () => {
      codes.start.mockResolvedValue({
        ok: true,
        challengeToken: proof.challengeToken,
        maskedEmail: 'a***@example.test',
      });
      await post('approval-code', {}).expect(200);
      codes.start.mockClear();
      await post('approval-code', {}, permission.replace(':EDIT', ':CREATE')).expect(403);
      expect(codes.start).not.toHaveBeenCalled();
    });
  });

  it('lets only a company admin change whether codes are needed', async () => {
    const held = 'operations.inventory.stock-in:EDIT';
    const server = () => request(app.getHttpServer());
    await server().get('/api/approval-settings').set(headers(held)).expect(200);
    await server()
      .put('/api/approval-settings')
      .set(headers(held))
      .send({ requireCode: false })
      .expect(403);
    await server().post('/api/approval-settings/approval-code').set(headers(held)).expect(403);
    expect(inventorySettings.upsert).not.toHaveBeenCalled();
  });
});
