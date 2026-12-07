import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module';
import { PrismaService } from './prisma/prisma.service';
import { InventoryService } from './inventory.service';
import { AccountingModule } from './accounting/accounting.module';
import { WarehouseAccessGuard } from './warehouse-access/warehouse-access.guard';
import { AuthDirectoryClient } from './warehouse-staff/auth-directory.client';
import { WarehouseStaffController } from './warehouse-staff/warehouse-staff.controller';
import { WarehouseStaffService } from './warehouse-staff/warehouse-staff.service';
import { InternalAccountingEventsController } from './internal-accounting-events.controller';
import {
  CategoriesController,
  UnitsController,
  LocationsController,
  ItemsController,
  StockController,
  PurchaseOrdersController,
  TransfersController,
  SupplierPaymentsController,
  StockMovementRequestsController,
  StockCorrectionsController,
  PartiesController,
  SubcategoriesController,
  VariantsController,
  AdjustmentReasonsController,
} from './inventory.controller';

@Module({
  imports: [AuthModule, AccountingModule],
  providers: [
    PrismaService,
    InventoryService,
    AuthDirectoryClient,
    WarehouseStaffService,
    WarehouseAccessGuard,
  ],
  controllers: [
    InternalAccountingEventsController,
    CategoriesController,
    UnitsController,
    LocationsController,
    ItemsController,
    StockController,
    PurchaseOrdersController,
    TransfersController,
    SupplierPaymentsController,
    StockMovementRequestsController,
    StockCorrectionsController,
    PartiesController,
    SubcategoriesController,
    VariantsController,
    AdjustmentReasonsController,
    WarehouseStaffController,
  ],
})
export class InventoryModule {}
