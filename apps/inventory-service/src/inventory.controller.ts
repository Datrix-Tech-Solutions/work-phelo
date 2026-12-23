import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  GoneException,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequestUser } from '@work-phelo/types';
import { JwtAuthGuard } from './auth/guards/jwt-auth.guard';
import { ModuleGuard } from './auth/guards/module.guard';
import { PermissionsGuard } from './auth/guards/permissions.guard';
import { RequireModule } from './auth/decorators/module.decorator';
import { RequireAnyPermission, RequirePermissions } from './auth/decorators/permissions.decorator';
import { StockMovementRequestKind, StockMovementType } from '../prisma/generated/client';
import { InventoryService } from './inventory.service';
import { ApprovalCodeService } from './approval/approval-code.service';
import { assertAt, assertRole, canAt, WarehouseAccess } from './warehouse-access/warehouse-access';
import { WarehouseAccessGuard, WarehouseRequest } from './warehouse-access/warehouse-access.guard';
import {
  CategoryDto,
  UpdateCategoryDto,
  UnitDto,
  UpdateUnitDto,
  LocationDto,
  UpdateLocationDto,
  ItemDto,
  BulkImportItemsDto,
  SupplierPaymentDto,
  ApprovalDto,
  RejectionDto,
  PurchaseInvoiceDto,
  StockInCorrectionDto,
  StockOutCorrectionDto,
  StockAdjustmentCorrectionDto,
  UpdateItemDto,
  PurchaseOrderDto,
  TransferOrderDto,
  ReceiveTransferDto,
  ReceivePurchaseOrderDto,
  AssignVariantDto,
  StockInBatchDto,
  StockOutBatchDto,
  StockAdjustmentBatchDto,
  StockBalanceQueryDto,
  StockLotQueryDto,
  PartyDto,
  UpdatePartyDto,
  PartyQueryDto,
  SubcategoryDto,
  UpdateSubcategoryDto,
  SubcategoryQueryDto,
  VariantDto,
  UpdateVariantDto,
  VariantQueryDto,
  AdjustmentReasonDto,
  UpdateAdjustmentReasonDto,
} from './inventory.dto';

type UserRequest = { user: RequestUser };

const STOCK = 'operations.inventory';
const TRANSFER_PROCESS =
  'Stock moves between warehouses through a transfer order: create it, approve it, then receive it.';
const DIRECT_PROCESS =
  'Stock only changes through an approval: submit a stock movement request and have it approved.';
const directPostingRemoved = (): never => {
  throw new GoneException(DIRECT_PROCESS);
};
const instantTransferRemoved = (): never => {
  throw new GoneException(TRANSFER_PROCESS);
};
/** Warehouse names are visible to everyone; what a warehouse holds is not. */
const forViewer = <T extends { id: string; itemCount: number }>(
  access: WarehouseAccess,
  location: T,
) => {
  const accessible = canAt(access, [`${STOCK}.locations:VIEW`], location.id);
  return { ...location, itemCount: accessible ? location.itemCount : 0, accessible };
};

@ApiTags('Inventory - Categories')
@ApiBearerAuth('access-token')
@Controller('categories')
@UseGuards(JwtAuthGuard, WarehouseAccessGuard, ModuleGuard, PermissionsGuard)
@RequireModule('operations')
export class CategoriesController {
  constructor(private readonly service: InventoryService) {}
  @Get()
  @RequirePermissions('operations.inventory.categories:VIEW')
  list(@Req() req: UserRequest) {
    return this.service.listCategory(req.user.tenantId);
  }
  @Post()
  @RequirePermissions('operations.inventory.categories:CREATE')
  create(@Req() req: UserRequest, @Body() dto: CategoryDto) {
    return this.service.createCategory(req.user.tenantId, dto);
  }
  @Get(':id')
  @RequirePermissions('operations.inventory.categories:VIEW')
  get(@Req() req: UserRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.getCategory(req.user.tenantId, id);
  }
  @Patch(':id')
  @RequirePermissions('operations.inventory.categories:EDIT')
  update(
    @Req() req: UserRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCategoryDto,
  ) {
    return this.service.updateCategory(req.user.tenantId, id, dto);
  }
  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('operations.inventory.categories:DELETE')
  delete(@Req() req: UserRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.deleteCategory(req.user.tenantId, id);
  }
}

@ApiTags('Inventory - Units')
@ApiBearerAuth('access-token')
@Controller('units')
@UseGuards(JwtAuthGuard, WarehouseAccessGuard, ModuleGuard, PermissionsGuard)
@RequireModule('operations')
export class UnitsController {
  constructor(private readonly service: InventoryService) {}
  @Get()
  @RequirePermissions('operations.inventory.units:VIEW')
  list(@Req() req: UserRequest) {
    return this.service.listUnit(req.user.tenantId);
  }
  @Post()
  @RequirePermissions('operations.inventory.units:CREATE')
  create(@Req() req: UserRequest, @Body() dto: UnitDto) {
    return this.service.createUnit(req.user.tenantId, dto);
  }
  @Get(':id')
  @RequirePermissions('operations.inventory.units:VIEW')
  get(@Req() req: UserRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.getUnit(req.user.tenantId, id);
  }
  @Patch(':id')
  @RequirePermissions('operations.inventory.units:EDIT')
  update(
    @Req() req: UserRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUnitDto,
  ) {
    return this.service.updateUnit(req.user.tenantId, id, dto);
  }
  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('operations.inventory.units:DELETE')
  delete(@Req() req: UserRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.deleteUnit(req.user.tenantId, id);
  }
}

@ApiTags('Inventory - Locations')
@ApiBearerAuth('access-token')
@Controller('locations')
@UseGuards(JwtAuthGuard, WarehouseAccessGuard, ModuleGuard, PermissionsGuard)
@RequireModule('operations')
export class LocationsController {
  constructor(private readonly service: InventoryService) {}
  @Get()
  @RequirePermissions('operations.inventory.locations:VIEW')
  async list(@Req() req: WarehouseRequest) {
    const rows = await this.service.listLocation(req.user.tenantId);
    return rows.map((row) => forViewer(req.warehouse, row));
  }
  @Post()
  @RequirePermissions('operations.inventory.locations:CREATE')
  create(@Req() req: UserRequest, @Body() dto: LocationDto) {
    return this.service.createLocation(req.user.tenantId, dto);
  }
  @Get(':id')
  @RequirePermissions('operations.inventory.locations:VIEW')
  async get(@Req() req: WarehouseRequest, @Param('id', ParseUUIDPipe) id: string) {
    return forViewer(req.warehouse, await this.service.getLocation(req.user.tenantId, id));
  }
  @Patch(':id')
  @RequirePermissions('operations.inventory.locations:EDIT')
  update(
    @Req() req: WarehouseRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateLocationDto,
  ) {
    assertAt(req.warehouse, [`${STOCK}.locations:EDIT`], id);
    return this.service.updateLocation(req.user.tenantId, id, dto);
  }
  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('operations.inventory.locations:DELETE')
  delete(@Req() req: WarehouseRequest, @Param('id', ParseUUIDPipe) id: string) {
    assertAt(req.warehouse, [`${STOCK}.locations:DELETE`], id);
    return this.service.deleteLocation(req.user.tenantId, id);
  }
}

@ApiTags('Inventory - Items')
@ApiBearerAuth('access-token')
@Controller('items')
@UseGuards(JwtAuthGuard, WarehouseAccessGuard, ModuleGuard, PermissionsGuard)
@RequireModule('operations')
export class ItemsController {
  constructor(private readonly service: InventoryService) {}
  @Get()
  @RequirePermissions('operations.inventory.items:VIEW')
  list(@Req() req: UserRequest) {
    return this.service.listItems(req.user.tenantId);
  }
  @Get(':id')
  @RequirePermissions('operations.inventory.items:VIEW')
  get(@Req() req: UserRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.getItem(req.user.tenantId, id);
  }
  @Post()
  @RequirePermissions('operations.inventory.items:CREATE')
  create(@Req() req: UserRequest, @Body() dto: ItemDto) {
    return this.service.createItem(req.user.tenantId, dto);
  }
  @Post(':id/generate-barcodes')
  @RequirePermissions('operations.inventory.items:EDIT')
  @ApiOperation({
    summary: 'Generate barcodes for an item and its variants',
    description: 'Fills in only the barcodes that are missing; existing ones never change.',
  })
  generateBarcodes(@Req() req: UserRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.generateBarcodes(req.user.tenantId, id);
  }
  @Post('bulk-import')
  @RequirePermissions('operations.inventory.items:CREATE')
  @ApiOperation({
    summary: 'Create items from spreadsheet rows',
    description:
      'Categories, subcategories and units of measure are matched by name and created when missing. Each row succeeds or fails on its own; an existing SKU is skipped.',
  })
  bulkImport(@Req() req: UserRequest, @Body() dto: BulkImportItemsDto) {
    return this.service.bulkImportItems(req.user.tenantId, dto);
  }
  @Patch(':id')
  @RequirePermissions('operations.inventory.items:EDIT')
  update(
    @Req() req: UserRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateItemDto,
  ) {
    return this.service.updateItem(req.user.tenantId, id, dto);
  }
}
@ApiTags('Inventory - Stock')
@ApiBearerAuth('access-token')
@Controller()
@UseGuards(JwtAuthGuard, WarehouseAccessGuard, ModuleGuard, PermissionsGuard)
@RequireModule('operations')
export class StockController {
  constructor(private readonly service: InventoryService) {}
  @Post('stock-in')
  @RequirePermissions('operations.inventory.stock-in:CREATE')
  receive() {
    return directPostingRemoved();
  }
  @Post('stock-in-batches')
  @RequirePermissions('operations.inventory.stock-in:CREATE')
  receiveBatch() {
    return directPostingRemoved();
  }
  @Post('stock-out')
  @RequirePermissions('operations.inventory.stock-out:CREATE')
  issue() {
    return directPostingRemoved();
  }
  @Post('stock-out-batches')
  @RequirePermissions('operations.inventory.stock-out:CREATE')
  issueBatch() {
    return directPostingRemoved();
  }
  @Post('stock-transfers')
  @RequirePermissions('operations.inventory.transfers:CREATE')
  transfer() {
    return instantTransferRemoved();
  }
  @Post('stock-transfer-batches')
  @RequirePermissions('operations.inventory.transfers:CREATE')
  transferBatch() {
    return instantTransferRemoved();
  }
  @Get('variant-balances')
  @RequirePermissions('operations.inventory.items:VIEW')
  async variantBalances(@Req() req: WarehouseRequest) {
    const rows = await this.service.variantBalances(req.user.tenantId);
    return rows.filter((row) => canAt(req.warehouse, [`${STOCK}.items:VIEW`], row.locationId));
  }
  @Post('variant-balances/assign')
  @RequirePermissions('operations.inventory.adjustments:CREATE')
  assignVariant(@Req() req: WarehouseRequest, @Body() dto: AssignVariantDto) {
    assertAt(req.warehouse, [`${STOCK}.adjustments:CREATE`], dto.locationId);
    return this.service.assignVariant(req.user.tenantId, req.user.id, dto);
  }
  @Get('stock-balances')
  @RequirePermissions('operations.inventory.items:VIEW')
  async balances(@Req() req: WarehouseRequest, @Query() query: StockBalanceQueryDto) {
    const rows = await this.service.balances(req.user.tenantId, query.status);
    return rows.filter((row) => canAt(req.warehouse, [`${STOCK}.items:VIEW`], row.locationId));
  }
  @Post('stock-adjustments')
  @RequirePermissions('operations.inventory.adjustments:CREATE')
  adjust() {
    return directPostingRemoved();
  }
  @Post('stock-adjustment-batches')
  @RequirePermissions('operations.inventory.adjustments:CREATE')
  adjustBatch() {
    return directPostingRemoved();
  }
  @Get('stock-lots')
  @RequireAnyPermission(
    'operations.inventory.items:VIEW',
    'operations.inventory.stock-in:VIEW',
    'operations.inventory.stock-out:VIEW',
  )
  async lots(@Req() req: WarehouseRequest, @Query() query: StockLotQueryDto) {
    const rows = await this.service.lots(req.user.tenantId, query.itemId);
    const view = ['items', 'stock-in', 'stock-out'].map((area) => `${STOCK}.${area}:VIEW`);
    return rows.filter((row) => canAt(req.warehouse, view, row.locationId));
  }
  @Get('stock-movements')
  @RequireAnyPermission(
    'operations.inventory.stock-in:VIEW',
    'operations.inventory.stock-out:VIEW',
    'operations.inventory.transfers:VIEW',
    'operations.inventory.adjustments:VIEW',
  )
  async movements(@Req() req: WarehouseRequest) {
    const types = (Object.keys(MOVEMENT_AREA) as StockMovementType[]).filter((type) =>
      can(req.user, `${STOCK}.${MOVEMENT_AREA[type]}:VIEW`),
    );
    const rows = await (isAdmin(req.user)
      ? this.service.movements(req.user.tenantId)
      : this.service.movements(req.user.tenantId, types));
    const visible = (row: (typeof rows)[number]) =>
      canAt(req.warehouse, [`${STOCK}.${MOVEMENT_AREA[row.type]}:VIEW`], row.locationId);
    // A transfer is two rows, and shows whole when either end is one of the user's warehouses.
    const pair = (row: (typeof rows)[number]) => row.transferId ?? row.stockTransferId;
    const transfers = new Set(rows.filter(visible).map(pair).filter(Boolean));
    return rows.filter((row) => visible(row) || (!!pair(row) && transfers.has(pair(row))));
  }
}

@ApiTags('Inventory - Customers and suppliers')
@ApiBearerAuth('access-token')
@Controller('parties')
@UseGuards(JwtAuthGuard, WarehouseAccessGuard, ModuleGuard, PermissionsGuard)
@RequireModule('operations')
export class PartiesController {
  constructor(private readonly service: InventoryService) {}
  @Get()
  @RequireAnyPermission(
    'operations.inventory.parties:VIEW',
    'operations.inventory.stock-in:CREATE',
    'operations.inventory.stock-out:CREATE',
  )
  list(@Req() req: UserRequest, @Query() query: PartyQueryDto) {
    return this.service.listParties(req.user.tenantId, query.kind);
  }
  @Post()
  @RequirePermissions('operations.inventory.parties:CREATE')
  create(@Req() req: UserRequest, @Body() dto: PartyDto) {
    return this.service.createParty(req.user.tenantId, dto);
  }
  @Get(':id')
  @RequirePermissions('operations.inventory.parties:VIEW')
  get(@Req() req: UserRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.getParty(req.user.tenantId, id);
  }
  @Patch(':id')
  @RequirePermissions('operations.inventory.parties:EDIT')
  update(
    @Req() req: UserRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePartyDto,
  ) {
    return this.service.updateParty(req.user.tenantId, id, dto);
  }
  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('operations.inventory.parties:DELETE')
  delete(@Req() req: UserRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.deleteParty(req.user.tenantId, id);
  }
}

@ApiTags('Inventory - Subcategories')
@ApiBearerAuth('access-token')
@Controller('subcategories')
@UseGuards(JwtAuthGuard, WarehouseAccessGuard, ModuleGuard, PermissionsGuard)
@RequireModule('operations')
export class SubcategoriesController {
  constructor(private readonly service: InventoryService) {}
  @Get()
  @RequireAnyPermission('operations.inventory.categories:VIEW', 'operations.inventory.items:VIEW')
  list(@Req() req: UserRequest, @Query() query: SubcategoryQueryDto) {
    return this.service.listSubcategories(req.user.tenantId, query.categoryId);
  }
  @Post()
  @RequirePermissions('operations.inventory.categories:CREATE')
  create(@Req() req: UserRequest, @Body() dto: SubcategoryDto) {
    return this.service.createSubcategory(req.user.tenantId, dto);
  }
  @Patch(':id')
  @RequirePermissions('operations.inventory.categories:EDIT')
  update(
    @Req() req: UserRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSubcategoryDto,
  ) {
    return this.service.updateSubcategory(req.user.tenantId, id, dto);
  }
  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('operations.inventory.categories:DELETE')
  delete(@Req() req: UserRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.deleteSubcategory(req.user.tenantId, id);
  }
}

@ApiTags('Inventory - Item variants')
@ApiBearerAuth('access-token')
@Controller('variants')
@UseGuards(JwtAuthGuard, WarehouseAccessGuard, ModuleGuard, PermissionsGuard)
@RequireModule('operations')
export class VariantsController {
  constructor(private readonly service: InventoryService) {}
  @Get()
  @RequirePermissions('operations.inventory.items:VIEW')
  list(@Req() req: UserRequest, @Query() query: VariantQueryDto) {
    return this.service.listVariants(req.user.tenantId, query.itemId);
  }
  @Post()
  @RequirePermissions('operations.inventory.items:CREATE')
  create(@Req() req: UserRequest, @Body() dto: VariantDto) {
    return this.service.createVariant(req.user.tenantId, dto);
  }
  @Patch(':id')
  @RequirePermissions('operations.inventory.items:EDIT')
  update(
    @Req() req: UserRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateVariantDto,
  ) {
    return this.service.updateVariant(req.user.tenantId, id, dto);
  }
  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('operations.inventory.items:EDIT')
  delete(@Req() req: UserRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.deleteVariant(req.user.tenantId, id);
  }
}

@ApiTags('Inventory - Adjustment reasons')
@ApiBearerAuth('access-token')
@Controller('adjustment-reasons')
@UseGuards(JwtAuthGuard, WarehouseAccessGuard, ModuleGuard, PermissionsGuard)
@RequireModule('operations')
export class AdjustmentReasonsController {
  constructor(private readonly service: InventoryService) {}
  @Get()
  @RequireAnyPermission(
    'operations.inventory.adjustments:VIEW',
    'operations.inventory.adjustments:CREATE',
  )
  list(@Req() req: UserRequest) {
    return this.service.listReasons(req.user.tenantId);
  }
  @Post()
  @RequirePermissions('operations.inventory.adjustments:CREATE')
  create(@Req() req: WarehouseRequest, @Body() dto: AdjustmentReasonDto) {
    assertRole(req.warehouse, `${STOCK}.adjustments:CREATE`);
    return this.service.createReason(req.user.tenantId, dto);
  }
  @Patch(':id')
  @RequirePermissions('operations.inventory.adjustments:EDIT')
  update(
    @Req() req: WarehouseRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAdjustmentReasonDto,
  ) {
    assertRole(req.warehouse, `${STOCK}.adjustments:EDIT`);
    return this.service.updateReason(req.user.tenantId, id, dto);
  }
  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions('operations.inventory.adjustments:DELETE')
  delete(@Req() req: WarehouseRequest, @Param('id', ParseUUIDPipe) id: string) {
    assertRole(req.warehouse, `${STOCK}.adjustments:DELETE`);
    return this.service.deleteReason(req.user.tenantId, id);
  }
}

@ApiTags('Inventory - Purchase orders')
@ApiBearerAuth('access-token')
@Controller('purchase-orders')
@UseGuards(JwtAuthGuard, WarehouseAccessGuard, ModuleGuard, PermissionsGuard)
@RequireModule('operations')
export class PurchaseOrdersController {
  constructor(
    private readonly service: InventoryService,
    private readonly codes: ApprovalCodeService,
  ) {}
  /** An order belongs to the warehouse that receives it. */
  private async requireWarehouse(req: WarehouseRequest, id: string, action: 'CREATE' | 'EDIT') {
    const order = await this.service.getPurchaseOrder(req.user.tenantId, id);
    assertAt(req.warehouse, [`${STOCK}.stock-in:${action}`], order.locationId);
    return order;
  }
  @Get()
  @RequirePermissions('operations.inventory.stock-in:VIEW')
  async list(@Req() req: WarehouseRequest) {
    const rows = await this.service.listPurchaseOrders(req.user.tenantId);
    return rows.filter((row) => canAt(req.warehouse, [`${STOCK}.stock-in:VIEW`], row.locationId));
  }
  @Get(':id')
  @RequirePermissions('operations.inventory.stock-in:VIEW')
  async get(@Req() req: WarehouseRequest, @Param('id', ParseUUIDPipe) id: string) {
    const order = await this.service.getPurchaseOrder(req.user.tenantId, id);
    assertAt(req.warehouse, [`${STOCK}.stock-in:VIEW`], order.locationId);
    return order;
  }
  @Post()
  @RequirePermissions('operations.inventory.stock-in:CREATE')
  create(@Req() req: WarehouseRequest, @Body() dto: PurchaseOrderDto) {
    assertAt(req.warehouse, [`${STOCK}.stock-in:CREATE`], dto.locationId);
    return this.service.createPurchaseOrder(req.user.tenantId, req.user.id, dto);
  }
  @Post(':id/invoices')
  @HttpCode(201)
  @RequirePermissions('operations.inventory.stock-in:CREATE')
  async invoice(
    @Req() req: WarehouseRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PurchaseInvoiceDto,
  ) {
    await this.requireWarehouse(req, id, 'CREATE');
    return this.service.recordPurchaseInvoice(req.user.tenantId, req.user.id, id, dto);
  }
  @Post(':id/receive')
  @HttpCode(201)
  @RequirePermissions('operations.inventory.stock-in:CREATE')
  async receive(
    @Req() req: WarehouseRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReceivePurchaseOrderDto,
  ) {
    await this.requireWarehouse(req, id, 'CREATE');
    return this.service.receivePurchaseOrder(req.user.tenantId, req.user.id, id, dto);
  }
  // Approving needs the resource's EDIT permission, which keeps it apart from placing an order.
  @Post(':id/approval-code')
  @HttpCode(200)
  @RequirePermissions('operations.inventory.stock-in:EDIT')
  async approvalCode(@Req() req: WarehouseRequest, @Param('id', ParseUUIDPipe) id: string) {
    const order = await this.requireWarehouse(req, id, 'EDIT');
    const record = { action: 'PURCHASE_ORDER' as const, id, version: order.updatedAt };
    return this.codes.send(req.user, record, `approve purchase order ${order.reference}`);
  }
  @Post(':id/approve')
  @HttpCode(200)
  @RequirePermissions('operations.inventory.stock-in:EDIT')
  async approve(
    @Req() req: WarehouseRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApprovalDto,
  ) {
    const order = await this.requireWarehouse(req, id, 'EDIT');
    const record = { action: 'PURCHASE_ORDER' as const, id, version: order.updatedAt };
    await this.codes.confirmApproval(req.user, record, dto);
    return this.service.approvePurchaseOrder(req.user.tenantId, req.user.id, id);
  }
  @Post(':id/reject')
  @HttpCode(200)
  @RequirePermissions('operations.inventory.stock-in:EDIT')
  async reject(
    @Req() req: WarehouseRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectionDto,
  ) {
    await this.requireWarehouse(req, id, 'EDIT');
    return this.service.rejectPurchaseOrder(req.user.tenantId, req.user.id, id, dto.reason);
  }
  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermissions('operations.inventory.stock-in:CREATE')
  async cancel(@Req() req: WarehouseRequest, @Param('id', ParseUUIDPipe) id: string) {
    await this.requireWarehouse(req, id, 'CREATE');
    return this.service.cancelPurchaseOrder(req.user.tenantId, id);
  }
  @Post(':id/close')
  @HttpCode(200)
  @RequirePermissions('operations.inventory.stock-in:CREATE')
  async close(@Req() req: WarehouseRequest, @Param('id', ParseUUIDPipe) id: string) {
    await this.requireWarehouse(req, id, 'CREATE');
    return this.service.closePurchaseOrder(req.user.tenantId, id);
  }
}

@ApiTags('Inventory - Transfers')
@ApiBearerAuth('access-token')
@Controller('transfers')
@UseGuards(JwtAuthGuard, WarehouseAccessGuard, ModuleGuard, PermissionsGuard)
@RequireModule('operations')
export class TransfersController {
  constructor(
    private readonly service: InventoryService,
    private readonly codes: ApprovalCodeService,
  ) {}
  private canView(
    req: WarehouseRequest,
    transfer: { sourceLocationId: string; destinationLocationId: string },
  ) {
    return [transfer.sourceLocationId, transfer.destinationLocationId].some((id) =>
      canAt(req.warehouse, [`${STOCK}.transfers:VIEW`], id),
    );
  }
  /** The sending warehouse approves and withdraws; the receiving one receives and closes. */
  private async requireEnd(
    req: WarehouseRequest,
    id: string,
    end: 'source' | 'destination',
    action: 'CREATE' | 'EDIT',
  ) {
    const transfer = await this.service.getTransfer(req.user.tenantId, id);
    assertAt(req.warehouse, [`${STOCK}.transfers:${action}`], transfer[`${end}LocationId`]);
    return transfer;
  }
  @Get()
  @RequirePermissions('operations.inventory.transfers:VIEW')
  async list(@Req() req: WarehouseRequest) {
    const rows = await this.service.listTransfers(req.user.tenantId);
    return rows.filter((row) => this.canView(req, row));
  }
  @Get(':id')
  @RequirePermissions('operations.inventory.transfers:VIEW')
  async get(@Req() req: WarehouseRequest, @Param('id', ParseUUIDPipe) id: string) {
    const transfer = await this.service.getTransfer(req.user.tenantId, id);
    if (!this.canView(req, transfer))
      throw new ForbiddenException("You don't have access to this warehouse.");
    return transfer;
  }
  @Post()
  @RequirePermissions('operations.inventory.transfers:CREATE')
  create(@Req() req: WarehouseRequest, @Body() dto: TransferOrderDto) {
    assertAt(req.warehouse, [`${STOCK}.transfers:CREATE`], dto.sourceLocationId);
    return this.service.createTransfer(req.user.tenantId, req.user.id, dto);
  }
  // A transfer still waiting for approval can be changed by whoever can place one.
  @Patch(':id')
  @RequirePermissions('operations.inventory.transfers:CREATE')
  async update(
    @Req() req: WarehouseRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TransferOrderDto,
  ) {
    await this.requireEnd(req, id, 'source', 'CREATE');
    assertAt(req.warehouse, [`${STOCK}.transfers:CREATE`], dto.sourceLocationId);
    return this.service.updateTransfer(req.user.tenantId, id, dto);
  }
  // Approving (which sends the stock), receiving and closing need the resource's EDIT permission, which keeps them
  // apart from placing a transfer.
  @Post(':id/approval-code')
  @HttpCode(200)
  @RequirePermissions('operations.inventory.transfers:EDIT')
  async approvalCode(@Req() req: WarehouseRequest, @Param('id', ParseUUIDPipe) id: string) {
    const transfer = await this.requireEnd(req, id, 'source', 'EDIT');
    const record = { action: 'TRANSFER' as const, id, version: transfer.updatedAt };
    return this.codes.send(req.user, record, `approve transfer ${transfer.reference}`);
  }
  @Post(':id/approve')
  @HttpCode(200)
  @RequirePermissions('operations.inventory.transfers:EDIT')
  async approve(
    @Req() req: WarehouseRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApprovalDto,
  ) {
    const transfer = await this.requireEnd(req, id, 'source', 'EDIT');
    const record = { action: 'TRANSFER' as const, id, version: transfer.updatedAt };
    await this.codes.confirmApproval(req.user, record, dto);
    return this.service.approveTransfer(req.user.tenantId, req.user.id, id);
  }
  @Post(':id/reject')
  @HttpCode(200)
  @RequirePermissions('operations.inventory.transfers:EDIT')
  async reject(
    @Req() req: WarehouseRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectionDto,
  ) {
    await this.requireEnd(req, id, 'source', 'EDIT');
    return this.service.rejectTransfer(req.user.tenantId, req.user.id, id, dto.reason);
  }
  @Post(':id/receive')
  @HttpCode(201)
  @RequirePermissions('operations.inventory.transfers:EDIT')
  async receive(
    @Req() req: WarehouseRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReceiveTransferDto,
  ) {
    await this.requireEnd(req, id, 'destination', 'EDIT');
    return this.service.receiveTransfer(req.user.tenantId, req.user.id, id, dto);
  }
  @Post(':id/cancel')
  @HttpCode(200)
  @RequirePermissions('operations.inventory.transfers:CREATE')
  async cancel(@Req() req: WarehouseRequest, @Param('id', ParseUUIDPipe) id: string) {
    await this.requireEnd(req, id, 'source', 'CREATE');
    return this.service.cancelTransfer(req.user.tenantId, id);
  }
  // Pulling back stock that is already on its way is as weighty as sending it: EDIT.
  @Post(':id/cancel-in-transit')
  @HttpCode(200)
  @RequirePermissions('operations.inventory.transfers:EDIT')
  async cancelInTransit(@Req() req: WarehouseRequest, @Param('id', ParseUUIDPipe) id: string) {
    await this.requireEnd(req, id, 'source', 'EDIT');
    return this.service.cancelInTransitTransfer(req.user.tenantId, req.user.id, id);
  }
  @Post(':id/close')
  @HttpCode(200)
  @RequirePermissions('operations.inventory.transfers:EDIT')
  async close(@Req() req: WarehouseRequest, @Param('id', ParseUUIDPipe) id: string) {
    await this.requireEnd(req, id, 'destination', 'EDIT');
    return this.service.closeTransfer(req.user.tenantId, id);
  }
}

@ApiTags('Inventory - Purchase orders')
@ApiBearerAuth('access-token')
@Controller('supplier-payments')
@UseGuards(JwtAuthGuard, WarehouseAccessGuard, ModuleGuard, PermissionsGuard)
@RequireModule('operations')
export class SupplierPaymentsController {
  constructor(private readonly service: InventoryService) {}
  @Get('accounting-options')
  @ApiOperation({ summary: 'Whether payments can be recorded in Accounting, and what it offers' })
  @RequirePermissions('operations.inventory.stock-in:CREATE')
  accountingOptions(@Req() req: UserRequest, @Query('supplierId') supplierId?: string) {
    return this.service.supplierPaymentAccountingOptions(
      req.user.tenantId,
      req.user.id,
      supplierId,
    );
  }
  @Post()
  @RequirePermissions('operations.inventory.stock-in:CREATE')
  async create(@Req() req: WarehouseRequest, @Body() dto: SupplierPaymentDto) {
    for (const { purchaseOrderId } of dto.allocations) {
      const order = await this.service.getPurchaseOrder(req.user.tenantId, purchaseOrderId);
      assertAt(req.warehouse, [`${STOCK}.stock-in:CREATE`], order.locationId);
    }
    return this.service.createSupplierPayment(req.user.tenantId, req.user.id, dto);
  }
}

const REQUEST_RESOURCE: Record<StockMovementRequestKind, string> = {
  STOCK_IN: 'operations.inventory.stock-in',
  STOCK_OUT: 'operations.inventory.stock-out',
  TRANSFER: 'operations.inventory.transfers',
  ADJUSTMENT: 'operations.inventory.adjustments',
};

const MOVEMENT_AREA: Record<StockMovementType, string> = {
  STOCK_IN: 'stock-in',
  STOCK_OUT: 'stock-out',
  TRANSFER_OUT: 'transfers',
  TRANSFER_IN: 'transfers',
  ADJUSTMENT_INCREASE: 'adjustments',
  ADJUSTMENT_DECREASE: 'adjustments',
};

/** The warehouses a movement waiting for approval names. */
const requestLocations = (payload: unknown): string[] => {
  const { locationId, sourceLocationId, destinationLocationId } = (payload ?? {}) as Record<
    string,
    unknown
  >;
  return [locationId, sourceLocationId, destinationLocationId].filter(
    (id): id is string => typeof id === 'string',
  );
};

const isAdmin = (user: RequestUser) => user.role === 'SUPER_ADMIN' || user.role === 'TENANT_ADMIN';
const can = (user: RequestUser, permission: string) =>
  isAdmin(user) || new Set(user.permissions).has(permission);

@ApiTags('Inventory - Stock movement approvals')
@ApiBearerAuth('access-token')
@Controller('stock-movement-requests')
@UseGuards(JwtAuthGuard, WarehouseAccessGuard, ModuleGuard, PermissionsGuard)
@RequireModule('operations')
export class StockMovementRequestsController {
  constructor(
    private readonly service: InventoryService,
    private readonly codes: ApprovalCodeService,
  ) {}
  @Get()
  @RequireAnyPermission(
    'operations.inventory.stock-in:VIEW',
    'operations.inventory.stock-out:VIEW',
    'operations.inventory.transfers:VIEW',
    'operations.inventory.adjustments:VIEW',
  )
  async list(@Req() req: WarehouseRequest) {
    const kinds = (Object.keys(REQUEST_RESOURCE) as StockMovementRequestKind[]).filter((k) =>
      can(req.user, `${REQUEST_RESOURCE[k]}:VIEW`),
    );
    const rows = await this.service.listMovementRequests(
      req.user.tenantId,
      isAdmin(req.user) ? undefined : kinds,
    );
    return rows.filter((row) =>
      requestLocations(row.payload).some((id) =>
        canAt(req.warehouse, [`${REQUEST_RESOURCE[row.kind]}:VIEW`], id),
      ),
    );
  }
  @Post('stock-in')
  @RequirePermissions('operations.inventory.stock-in:CREATE')
  stockIn(@Req() req: WarehouseRequest, @Body() dto: StockInBatchDto) {
    assertAt(req.warehouse, [`${REQUEST_RESOURCE.STOCK_IN}:CREATE`], dto.locationId);
    return this.service.submitMovementRequest(req.user.tenantId, req.user.id, 'STOCK_IN', dto);
  }
  @Post('stock-out')
  @RequirePermissions('operations.inventory.stock-out:CREATE')
  stockOut(@Req() req: WarehouseRequest, @Body() dto: StockOutBatchDto) {
    assertAt(req.warehouse, [`${REQUEST_RESOURCE.STOCK_OUT}:CREATE`], dto.locationId);
    return this.service.submitMovementRequest(req.user.tenantId, req.user.id, 'STOCK_OUT', dto);
  }
  @Post('transfer')
  @RequirePermissions('operations.inventory.transfers:CREATE')
  transfer() {
    return instantTransferRemoved();
  }
  @Post('adjustment')
  @RequirePermissions('operations.inventory.adjustments:CREATE')
  adjustment(@Req() req: WarehouseRequest, @Body() dto: StockAdjustmentBatchDto) {
    assertAt(req.warehouse, [`${REQUEST_RESOURCE.ADJUSTMENT}:CREATE`], dto.locationId);
    return this.service.submitMovementRequest(req.user.tenantId, req.user.id, 'ADJUSTMENT', dto);
  }
  // Approving needs the EDIT permission of the kind of movement, apart from creating one.
  private async requireApprover(req: WarehouseRequest, id: string) {
    const request = await this.service.getMovementRequest(req.user.tenantId, id);
    const permission = `${REQUEST_RESOURCE[request.kind]}:EDIT`;
    if (!can(req.user, permission))
      throw new ForbiddenException('You do not have permission to approve this');
    // For a transfer asked for the old way, the first location is the sending warehouse.
    assertAt(req.warehouse, [permission], ...requestLocations(request.payload).slice(0, 1));
    return request;
  }
  @Post(':id/approval-code')
  @HttpCode(200)
  @RequireAnyPermission(
    'operations.inventory.stock-in:EDIT',
    'operations.inventory.stock-out:EDIT',
    'operations.inventory.transfers:EDIT',
    'operations.inventory.adjustments:EDIT',
  )
  async approvalCode(@Req() req: WarehouseRequest, @Param('id', ParseUUIDPipe) id: string) {
    const request = await this.requireApprover(req, id);
    if (request.kind === 'TRANSFER') instantTransferRemoved();
    const record = { action: 'STOCK_MOVEMENT' as const, id, version: request.createdAt };
    const kind = request.kind.toLowerCase().replace('_', ' ');
    const subject = request.reference
      ? `approve ${kind} ${request.reference}`
      : `approve a ${kind} request`;
    return this.codes.send(req.user, record, subject);
  }
  @Post(':id/approve')
  @HttpCode(200)
  @RequireAnyPermission(
    'operations.inventory.stock-in:EDIT',
    'operations.inventory.stock-out:EDIT',
    'operations.inventory.transfers:EDIT',
    'operations.inventory.adjustments:EDIT',
  )
  async approve(
    @Req() req: WarehouseRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApprovalDto,
  ) {
    const request = await this.requireApprover(req, id);
    if (request.kind === 'TRANSFER') instantTransferRemoved();
    // A request cannot be edited, so when it was made is its only version.
    const record = { action: 'STOCK_MOVEMENT' as const, id, version: request.createdAt };
    await this.codes.confirmApproval(req.user, record, dto);
    return this.service.approveMovementRequest(req.user.tenantId, req.user.id, id);
  }
  @Post(':id/reject')
  @HttpCode(200)
  @RequireAnyPermission(
    'operations.inventory.stock-in:EDIT',
    'operations.inventory.stock-out:EDIT',
    'operations.inventory.transfers:EDIT',
    'operations.inventory.adjustments:EDIT',
  )
  async reject(
    @Req() req: WarehouseRequest,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectionDto,
  ) {
    await this.requireApprover(req, id);
    return this.service.rejectMovementRequest(req.user.tenantId, req.user.id, id, dto.reason);
  }
}

const CHANGE_PERMISSIONS = Object.values(REQUEST_RESOURCE).flatMap((r) => [
  `${r}:EDIT`,
  `${r}:DELETE`,
]);

@ApiTags('Inventory - Stock movement corrections')
@ApiBearerAuth('access-token')
@Controller('stock-corrections')
@UseGuards(JwtAuthGuard, WarehouseAccessGuard, ModuleGuard, PermissionsGuard)
@RequireModule('operations')
export class StockCorrectionsController {
  constructor(private readonly service: InventoryService) {}
  // Changing a posted movement needs EDIT on its kind (cancel, reverse) or DELETE (delete), in
  // every warehouse the movement and its correction touch.
  private async require(
    req: WarehouseRequest,
    key: string,
    action: 'EDIT' | 'DELETE',
    ...locationIds: string[]
  ) {
    const rows = await this.service.movementRows(req.user.tenantId, key);
    const permission = `${STOCK}.${MOVEMENT_AREA[rows[0].type]}:${action}`;
    if (!can(req.user, permission))
      throw new ForbiddenException('You do not have permission to change this movement');
    assertAt(req.warehouse, [permission], ...rows.map((row) => row.locationId), ...locationIds);
    return rows;
  }
  private async correct(
    req: WarehouseRequest,
    dto: { movementId: string; state: 'CANCELLED' | 'DELETED' },
    kind: Exclude<StockMovementRequestKind, 'TRANSFER'>,
    body: StockInBatchDto | StockOutBatchDto | StockAdjustmentBatchDto,
  ) {
    const action = dto.state === 'DELETED' ? 'DELETE' : 'EDIT';
    const rows = await this.require(req, dto.movementId, action, body.locationId);
    // Putting a transfer back would move stock between warehouses without the process.
    if (rows.some((row) => MOVEMENT_AREA[row.type] === 'transfers')) instantTransferRemoved();
    return this.service.correctMovement(
      req.user.tenantId,
      req.user.id,
      dto.movementId,
      dto.state,
      kind,
      body,
    );
  }
  @Post(':id/reverse')
  @HttpCode(200)
  @RequireAnyPermission(...CHANGE_PERMISSIONS)
  async reverse(@Req() req: WarehouseRequest, @Param('id', ParseUUIDPipe) id: string) {
    await this.require(req, id, 'EDIT');
    return this.service.reverseMovement(req.user.tenantId, req.user.id, id);
  }
  // The counter movement for a stock in is a stock out, and so on; each route takes its body.
  @Post('stock-in')
  @RequireAnyPermission(...CHANGE_PERMISSIONS)
  stockIn(@Req() req: WarehouseRequest, @Body() dto: StockInCorrectionDto) {
    return this.correct(req, dto, 'STOCK_IN', dto.body);
  }
  @Post('stock-out')
  @RequireAnyPermission(...CHANGE_PERMISSIONS)
  stockOut(@Req() req: WarehouseRequest, @Body() dto: StockOutCorrectionDto) {
    return this.correct(req, dto, 'STOCK_OUT', dto.body);
  }
  @Post('transfer')
  @RequireAnyPermission(...CHANGE_PERMISSIONS)
  transfer() {
    return instantTransferRemoved();
  }
  @Post('adjustment')
  @RequireAnyPermission(...CHANGE_PERMISSIONS)
  adjustment(@Req() req: WarehouseRequest, @Body() dto: StockAdjustmentCorrectionDto) {
    return this.correct(req, dto, 'ADJUSTMENT', dto.body);
  }
}
