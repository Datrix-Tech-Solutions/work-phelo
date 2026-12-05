import { applyDecorators } from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsDecimal,
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { OmitType, PartialType, PickType, ApiProperty } from '@nestjs/swagger';
import {
  InventoryItemStatus,
  InventoryConfigurationStatus,
  StockLocationType,
  StockOutPurpose,
  PartyKind,
  SupplierPaymentMethod,
} from '../prisma/generated/client';

const lotIdField = (description: string) =>
  applyDecorators(
    ApiProperty({ required: false, nullable: true, format: 'uuid', type: String, description }),
    IsOptional(),
    IsUUID(),
  );

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
// A calendar date with no time, e.g. 2026-11-09.
const DATE_ONLY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const decimal = ({ value }: { value: unknown }) =>
  typeof value === 'number' ? String(value) : value;

export class NameDto {
  @ApiProperty({ example: 'Office' })
  @Transform(trim)
  @IsString()
  @Length(1, 150)
  name!: string;
}
export class ConfigurationDto extends NameDto {
  @ApiProperty({ required: false, default: 'ACTIVE', enum: InventoryConfigurationStatus })
  @ValidateIf((_o, value) => value !== undefined)
  @IsEnum(InventoryConfigurationStatus)
  status?: InventoryConfigurationStatus;
}
export class DescribedConfigurationDto extends ConfigurationDto {
  @ApiProperty({ required: false, nullable: true, type: String })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(4000)
  description?: string | null;
}
export class CategoryDto extends DescribedConfigurationDto {
  @ApiProperty({ required: false, nullable: true, type: String, maxLength: 100 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  icon?: string | null;
}
export class UpdateCategoryDto extends PartialType(CategoryDto, { skipNullProperties: false }) {}
export class UnitDto extends DescribedConfigurationDto {
  @ApiProperty({
    required: false,
    maxLength: 10,
    description:
      'Send the chosen symbol. Omission preserves legacy clients with an identifier-derived fallback.',
  })
  @ValidateIf((_o, value) => value !== undefined)
  @Transform(trim)
  @IsString()
  @Length(1, 10)
  symbol?: string;
}
export class UpdateUnitDto extends PartialType(UnitDto, { skipNullProperties: false }) {}
export class LocationDto extends ConfigurationDto {
  @ApiProperty({ required: false, enum: StockLocationType, default: 'WAREHOUSE' })
  @ValidateIf((_o, value) => value !== undefined)
  @IsEnum(StockLocationType)
  type?: StockLocationType;

  @ApiProperty({
    required: false,
    maxLength: 50,
    description:
      'Trimmed uppercase tenant-unique code. Omission generates LOC-<id> for legacy clients.',
  })
  @ValidateIf((_o, value) => value !== undefined)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsString()
  @Length(1, 50)
  code?: string;

  @ApiProperty({ required: false, nullable: true, type: String })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(4000)
  address?: string | null;
}
export class UpdateLocationDto extends PartialType(LocationDto, { skipNullProperties: false }) {}

export class ItemDto extends NameDto {
  @ApiProperty({ example: 'PAPER-001' })
  @Transform(trim)
  @IsString()
  @Length(1, 100)
  sku!: string;
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  categoryId!: string;
  @ApiProperty({ format: 'uuid', required: false, nullable: true, type: String })
  @IsOptional()
  @IsUUID()
  subcategoryId?: string | null;
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  unitOfMeasureId!: string;
  @ApiProperty({ required: false, nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  description?: string | null;

  @ApiProperty({ required: false, nullable: true, type: String, example: '12.5000' })
  @IsOptional()
  @Transform(decimal)
  @IsDecimal({ decimal_digits: '0,4', force_decimal: false })
  @Matches(/^\d{1,14}(\.\d{1,4})?$/)
  costPrice?: string | null;

  @ApiProperty({ required: false, nullable: true, type: String })
  @IsOptional()
  @Transform(decimal)
  @IsDecimal({ decimal_digits: '0,4', force_decimal: false })
  @Matches(/^\d{1,14}(\.\d{1,4})?$/)
  sellingPrice?: string | null;

  @ApiProperty({ required: false, nullable: true, type: String })
  @IsOptional()
  @Transform(decimal)
  @IsDecimal({ decimal_digits: '0,4', force_decimal: false })
  @Matches(/^\d{1,14}(\.\d{1,4})?$/)
  reorderLevel?: string | null;

  @ApiProperty({ required: false, nullable: true, type: String })
  @IsOptional()
  @Transform(decimal)
  @IsDecimal({ decimal_digits: '0,4', force_decimal: false })
  @Matches(/^\d{1,14}(\.\d{1,4})?$/)
  maxStock?: string | null;

  @ApiProperty({
    required: false,
    default: false,
    description:
      'Perishable items must carry an expiry date on every stock in line; non-perishable items take no manufacturing or expiry date.',
  })
  @ValidateIf((_o, value) => value !== undefined)
  @IsBoolean()
  isPerishable?: boolean;

  @ApiProperty({ required: false, enum: InventoryItemStatus, default: 'ACTIVE' })
  @ValidateIf((_o, value) => value !== undefined)
  @IsEnum(InventoryItemStatus)
  status?: InventoryItemStatus;
}
export class UpdateItemDto extends PartialType(ItemDto, { skipNullProperties: false }) {}

export class StockInDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  itemId!: string;
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  locationId!: string;
  @ApiProperty({ type: String, example: '1.2500' })
  @Transform(decimal)
  @IsDecimal({ decimal_digits: '0,4', force_decimal: false })
  @Matches(/^(?=.*[1-9])\d{1,14}(\.\d{1,4})?$/)
  quantity!: string;
  @ApiProperty({
    required: false,
    nullable: true,
    type: String,
    maxLength: 100,
    description:
      "Name of one of the item's variants. Stock in creates the variant if the item doesn't have it yet; every other movement needs an existing one.",
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, 100)
  variant?: string | null;
  @ApiProperty({ example: '2026-11-02', description: 'ISO date or date-time received' })
  @IsDateString({ strict: true })
  dateReceived!: string;

  @ApiProperty({
    required: false,
    nullable: true,
    type: String,
    maxLength: 100,
    description: 'Batch or lot number of the stock received. Optional.',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, 100)
  lotNumber?: string | null;
  @ApiProperty({
    required: false,
    nullable: true,
    type: String,
    example: '2026-10-01',
    description: 'Perishable items only. Date the goods were made (YYYY-MM-DD).',
  })
  @IsOptional()
  @Matches(DATE_ONLY, { message: 'manufactureDate must be a date in YYYY-MM-DD format' })
  manufactureDate?: string | null;
  @ApiProperty({
    required: false,
    nullable: true,
    type: String,
    example: '2027-10-01',
    description: 'Required for perishable items, not allowed for others (YYYY-MM-DD).',
  })
  @IsOptional()
  @Matches(DATE_ONLY, { message: 'expiryDate must be a date in YYYY-MM-DD format' })
  expiryDate?: string | null;
  @lotIdField(
    'Receive into this existing batch/lot (same item, location and variant) instead of starting a new one. Cannot be combined with a lot number or dates.',
  )
  lotId?: string | null;

  @ApiProperty({ required: false, nullable: true, type: String, example: '12.5000' })
  @IsOptional()
  @Transform(decimal)
  @IsDecimal({ decimal_digits: '0,4', force_decimal: false })
  @Matches(/^\d{1,14}(\.\d{1,4})?$/)
  unitCost?: string | null;
  @ApiProperty({ required: false, nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  source?: string | null;
  @ApiProperty({ required: false, nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  supplier?: string | null;
  @ApiProperty({ required: false, nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  reference?: string | null;
  @ApiProperty({ required: false, nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  notes?: string | null;
}

export class StockOutDto extends PickType(StockInDto, [
  'itemId',
  'locationId',
  'quantity',
  'variant',
  'reference',
  'notes',
] as const) {
  @ApiProperty({ example: '2026-11-02', description: 'ISO issue date or date-time' })
  @IsDateString({ strict: true })
  date!: string;

  @ApiProperty({ enum: StockOutPurpose, description: 'Required for every stock issue' })
  @IsEnum(StockOutPurpose)
  purpose!: StockOutPurpose;

  @lotIdField(
    'Issue from this batch/lot. Without one, stock is taken from the batches at the location, earliest expiry first, then from stock that has no batch.',
  )
  lotId?: string | null;

  @ApiProperty({ required: false, nullable: true, type: String })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  recipient?: string | null;
}

export enum StockAdjustmentType {
  INCREASE = 'INCREASE',
  DECREASE = 'DECREASE',
}

export enum StockBalanceStatus {
  LOW_STOCK = 'LOW_STOCK',
  OUT_OF_STOCK = 'OUT_OF_STOCK',
}

export class StockLotQueryDto {
  @ApiProperty({ required: false, format: 'uuid' })
  @IsOptional()
  @IsUUID()
  itemId?: string;
}

export class StockBalanceQueryDto {
  @ApiProperty({ required: false, enum: StockBalanceStatus })
  @IsOptional()
  @IsEnum(StockBalanceStatus)
  status?: StockBalanceStatus;
}

export class StockAdjustmentDto extends PickType(StockInDto, [
  'itemId',
  'locationId',
  'quantity',
  'variant',
  'reference',
  'notes',
] as const) {
  @ApiProperty({ enum: StockAdjustmentType })
  @IsEnum(StockAdjustmentType)
  type!: StockAdjustmentType;

  @ApiProperty({
    description: 'Code of one of the company adjustment reasons (see GET /adjustment-reasons)',
    maxLength: 100,
  })
  @Transform(trim)
  @IsString()
  @Length(1, 100)
  reason!: string;

  @ApiProperty({ example: '2026-11-03', description: 'ISO adjustment date or date-time' })
  @IsDateString({ strict: true })
  date!: string;

  @lotIdField(
    'A decrease draws on this batch/lot (without one: earliest expiry first, then stock with no batch). An increase adds to this existing batch; without one it adds unbatched stock.',
  )
  lotId?: string | null;
}

export class AssignVariantDto extends PickType(StockInDto, [
  'itemId',
  'locationId',
  'quantity',
  'notes',
] as const) {
  @ApiProperty({ maxLength: 100, description: 'Name of an existing variant of the item' })
  @Transform(trim)
  @IsString()
  @Length(1, 100)
  variant!: string;
}

export class StockTransferDto extends PickType(StockInDto, [
  'itemId',
  'quantity',
  'variant',
  'reference',
  'notes',
] as const) {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  sourceLocationId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  destinationLocationId!: string;

  @ApiProperty({ example: '2026-11-02', description: 'ISO transfer date or date-time' })
  @IsDateString({ strict: true })
  date!: string;

  @lotIdField(
    'Move this batch/lot from the source. Without one, batches are drawn earliest expiry first, then stock with no batch. The batch continues at the destination with the same number and dates.',
  )
  lotId?: string | null;
}

// Batches: several items saved together as one movement. Every line is applied in one database
// transaction, so either all of them post or none do, and they share a batchId.
export const MAX_BATCH_LINES = 100;

const batchLines = (line: new () => object) =>
  applyDecorators(
    ApiProperty({ type: [line], minItems: 1, maxItems: MAX_BATCH_LINES }),
    IsArray(),
    ArrayMinSize(1),
    ArrayMaxSize(MAX_BATCH_LINES),
    ValidateNested({ each: true }),
    Type(() => line),
  );

export class StockInLineDto extends PickType(StockInDto, [
  'itemId',
  'quantity',
  'variant',
  'unitCost',
  'lotNumber',
  'manufactureDate',
  'expiryDate',
  'lotId',
] as const) {}
export class StockInBatchDto extends PickType(StockInDto, [
  'locationId',
  'dateReceived',
  'source',
  'supplier',
  'reference',
  'notes',
] as const) {
  @batchLines(StockInLineDto)
  lines!: StockInLineDto[];
}

export class StockLineDto extends PickType(StockInDto, [
  'itemId',
  'quantity',
  'variant',
] as const) {}
export class StockTransferLineDto extends PickType(StockTransferDto, [
  'itemId',
  'quantity',
  'variant',
  'lotId',
] as const) {}
export class StockAdjustmentLineDto extends PickType(StockAdjustmentDto, [
  'itemId',
  'quantity',
  'variant',
  'lotId',
] as const) {}
export class StockOutLineDto extends PickType(StockOutDto, [
  'itemId',
  'quantity',
  'variant',
  'lotId',
] as const) {}
export class StockOutBatchDto extends PickType(StockOutDto, [
  'locationId',
  'date',
  'purpose',
  'recipient',
  'reference',
  'notes',
] as const) {
  @batchLines(StockOutLineDto)
  lines!: StockOutLineDto[];
}

export class StockTransferBatchDto extends PickType(StockTransferDto, [
  'sourceLocationId',
  'destinationLocationId',
  'date',
  'reference',
  'notes',
] as const) {
  @batchLines(StockTransferLineDto)
  lines!: StockTransferLineDto[];
}

export class StockAdjustmentBatchDto extends PickType(StockAdjustmentDto, [
  'locationId',
  'type',
  'reason',
  'date',
  'reference',
  'notes',
] as const) {
  @batchLines(StockAdjustmentLineDto)
  lines!: StockAdjustmentLineDto[];
}

export class PartyDto extends NameDto {
  @ApiProperty({ enum: PartyKind })
  @IsEnum(PartyKind)
  kind!: PartyKind;

  @ApiProperty({ required: false, nullable: true, type: String })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(150)
  contactPerson?: string | null;

  @ApiProperty({ required: false, nullable: true, type: String })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(50)
  phone?: string | null;

  @ApiProperty({ required: false, nullable: true, type: String })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(150)
  email?: string | null;

  @ApiProperty({ required: false, nullable: true, type: String })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(4000)
  address?: string | null;

  @ApiProperty({ required: false, default: 'ACTIVE', enum: InventoryConfigurationStatus })
  @ValidateIf((_o, value) => value !== undefined)
  @IsEnum(InventoryConfigurationStatus)
  status?: InventoryConfigurationStatus;
}
export class UpdatePartyDto extends PartialType(OmitType(PartyDto, ['kind'] as const), {
  skipNullProperties: false,
}) {}
export class PartyQueryDto {
  @ApiProperty({ required: false, enum: PartyKind })
  @IsOptional()
  @IsEnum(PartyKind)
  kind?: PartyKind;
}

export class SubcategoryDto extends ConfigurationDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  categoryId!: string;
}
export class UpdateSubcategoryDto extends PartialType(ConfigurationDto) {}
export class SubcategoryQueryDto {
  @ApiProperty({ required: false, format: 'uuid' })
  @IsOptional()
  @IsUUID()
  categoryId?: string;
}

export class VariantDto extends ConfigurationDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  itemId!: string;
}
export class UpdateVariantDto extends PartialType(ConfigurationDto) {}
export class VariantQueryDto {
  @ApiProperty({ required: false, format: 'uuid' })
  @IsOptional()
  @IsUUID()
  itemId?: string;
}

export class AdjustmentReasonDto extends ConfigurationDto {}
export class UpdateAdjustmentReasonDto extends PartialType(ConfigurationDto) {}

const POSITIVE_QUANTITY = /^(?=.*[1-9])\d{1,14}(\.\d{1,4})?$/;
const QUANTITY = /^\d{1,14}(\.\d{1,4})?$/;

export class PurchaseOrderLineDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  itemId!: string;
  @ApiProperty({
    required: false,
    nullable: true,
    type: String,
    maxLength: 100,
    description:
      "Name of a variant of the item. Receiving the order adds it if the item doesn't have it yet.",
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, 100)
  variant?: string | null;
  @ApiProperty({ type: String, example: '100' })
  @Transform(decimal)
  @IsDecimal({ decimal_digits: '0,4', force_decimal: false })
  @Matches(POSITIVE_QUANTITY)
  quantity!: string;
}

export class PurchaseOrderDto {
  @ApiProperty({
    required: false,
    nullable: true,
    type: String,
    maxLength: 64,
    description: 'Generated when left out.',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, 64)
  reference?: string | null;
  @ApiProperty({ example: '2026-11-11' })
  @Matches(DATE_ONLY, { message: 'orderDate must be a date in YYYY-MM-DD format' })
  orderDate!: string;
  @ApiProperty({ required: false, nullable: true, type: String, example: '2026-11-20' })
  @IsOptional()
  @Matches(DATE_ONLY, { message: 'expectedDate must be a date in YYYY-MM-DD format' })
  expectedDate?: string | null;
  @ApiProperty({ format: 'uuid', description: 'A supplier.' })
  @IsUUID()
  supplierId!: string;
  @ApiProperty({ format: 'uuid', description: 'The warehouse the order is delivered to.' })
  @IsUUID()
  locationId!: string;
  @ApiProperty({ required: false, nullable: true, type: String, maxLength: 100, example: 'Net 30' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  paymentTerms?: string | null;
  @ApiProperty({ required: false, nullable: true, type: String, maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string | null;
  @batchLines(PurchaseOrderLineDto)
  lines!: PurchaseOrderLineDto[];
}

export class ReceiveLineDto {
  @ApiProperty({ format: 'uuid', description: 'A line of the purchase order.' })
  @IsUUID()
  lineId!: string;
  @ApiProperty({
    type: String,
    example: '100',
    description:
      'Units of the invoiced quantity that arrived. Cannot exceed what is invoiced and not yet received.',
  })
  @Transform(decimal)
  @IsDecimal({ decimal_digits: '0,4', force_decimal: false })
  @Matches(QUANTITY)
  receivedQuantity!: string;
  @ApiProperty({
    required: false,
    type: String,
    example: '50',
    description:
      'Free units on top of the order. Stocked and valued at the invoiced unit cost but not paid for.',
  })
  @IsOptional()
  @Transform(decimal)
  @IsDecimal({ decimal_digits: '0,4', force_decimal: false })
  @Matches(QUANTITY)
  extraQuantity?: string;
  @ApiProperty({
    required: false,
    type: String,
    example: '2',
    description:
      'Units that arrived damaged. Not added to stock and not counted as received, so they stay outstanding. Together with the received units it cannot exceed what is invoiced and not yet received.',
  })
  @IsOptional()
  @Transform(decimal)
  @IsDecimal({ decimal_digits: '0,4', force_decimal: false })
  @Matches(QUANTITY)
  damagedQuantity?: string;
  @ApiProperty({ required: false, nullable: true, type: String, maxLength: 100 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, 100)
  lotNumber?: string | null;
  @ApiProperty({ required: false, nullable: true, type: String, example: '2026-10-01' })
  @IsOptional()
  @Matches(DATE_ONLY, { message: 'manufactureDate must be a date in YYYY-MM-DD format' })
  manufactureDate?: string | null;
  @ApiProperty({ required: false, nullable: true, type: String, example: '2027-10-01' })
  @IsOptional()
  @Matches(DATE_ONLY, { message: 'expiryDate must be a date in YYYY-MM-DD format' })
  expiryDate?: string | null;
}

export class ReceivePurchaseOrderDto {
  @ApiProperty({ example: '2026-11-15' })
  @IsDateString({ strict: true })
  dateReceived!: string;
  @ApiProperty({ required: false, nullable: true, type: String, maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string | null;
  @batchLines(ReceiveLineDto)
  lines!: ReceiveLineDto[];
}

const DECIMAL_FIELD = (description?: string) =>
  applyDecorators(
    ApiProperty({ required: false, nullable: true, type: String, example: '12.5000', description }),
    IsOptional(),
    Transform(decimal),
    IsDecimal({ decimal_digits: '0,4', force_decimal: false }),
    Matches(/^\d{1,14}(\.\d{1,4})?$/),
  );

/** One spreadsheet row. Category, subcategory and unit are given by name; missing ones are created. */
export class BulkImportItemRowDto extends NameDto {
  @ApiProperty({ example: 'PAPER-001' })
  @Transform(trim)
  @IsString()
  @Length(1, 100)
  sku!: string;
  @ApiProperty({ example: 'Stationery' })
  @Transform(trim)
  @IsString()
  @Length(1, 150)
  category!: string;
  @ApiProperty({ required: false, nullable: true, type: String, example: 'Paper' })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, 150)
  subcategory?: string | null;
  @ApiProperty({ example: 'Box' })
  @Transform(trim)
  @IsString()
  @Length(1, 150)
  unit!: string;
  @ApiProperty({
    required: false,
    nullable: true,
    type: String,
    maxLength: 10,
    description:
      'Symbol for a unit that has to be created. Defaults to the start of the unit name.',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, 10)
  unitSymbol?: string | null;
  @ApiProperty({ required: false, nullable: true, type: String })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(4000)
  description?: string | null;
  @DECIMAL_FIELD()
  costPrice?: string | null;
  @DECIMAL_FIELD()
  sellingPrice?: string | null;
  @DECIMAL_FIELD()
  reorderLevel?: string | null;
  @DECIMAL_FIELD()
  maxStock?: string | null;
  @ApiProperty({
    required: false,
    type: [String],
    maxItems: 50,
    description: 'Names of variants to add to the new item. Repeated names are added once.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @Transform(({ value }: { value: unknown }) =>
    Array.isArray(value) ? value.map((v: unknown) => trim({ value: v })) : value,
  )
  @IsString({ each: true })
  @Length(1, 100, { each: true })
  variants?: string[];
  @ApiProperty({ required: false, default: false })
  @ValidateIf((_o, value) => value !== undefined)
  @IsBoolean()
  isPerishable?: boolean;
  @ApiProperty({ required: false, enum: InventoryItemStatus, default: 'ACTIVE' })
  @ValidateIf((_o, value) => value !== undefined)
  @IsEnum(InventoryItemStatus)
  status?: InventoryItemStatus;
}

export class BulkImportItemsDto {
  @ApiProperty({ type: [BulkImportItemRowDto], maxItems: 1000 })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => BulkImportItemRowDto)
  rows!: BulkImportItemRowDto[];
}

const MONEY = /^(?=.*[1-9])\d{1,14}(\.\d{1,4})?$/;

export class PaymentAllocationDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  purchaseOrderId!: string;
  @ApiProperty({ type: String, example: '100.00', description: 'Paid toward this order.' })
  @Transform(decimal)
  @IsDecimal({ decimal_digits: '0,4', force_decimal: false })
  @Matches(MONEY)
  amount!: string;
}

export class PaymentAccountingDto {
  @ApiProperty({
    format: 'uuid',
    description: 'A payable transaction type linked to Inventory in Accounting.',
  })
  @IsUUID()
  transactionTypeId!: string;
  @ApiProperty({
    required: false,
    format: 'uuid',
    description: 'Needed the first time this supplier is recorded in Accounting.',
  })
  @IsOptional()
  @IsUUID()
  entityTypeId?: string;
}

export class SupplierPaymentDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  supplierId!: string;
  @ApiProperty({ example: '2026-11-15' })
  @IsDateString({ strict: true })
  paymentDate!: string;
  @ApiProperty({ enum: SupplierPaymentMethod })
  @IsEnum(SupplierPaymentMethod)
  method!: SupplierPaymentMethod;
  @ApiProperty({ required: false, nullable: true, type: String, maxLength: 100 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, 100)
  reference?: string | null;
  @ApiProperty({ required: false, nullable: true, type: String, maxLength: 500 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  notes?: string | null;
  @ApiProperty({
    required: false,
    type: PaymentAccountingDto,
    description:
      'Also record the payment in Accounting. The payment is saved as paid either way; Accounting only reviews and posts it.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => PaymentAccountingDto)
  accounting?: PaymentAccountingDto;
  @ApiProperty({
    type: [PaymentAllocationDto],
    description: 'How much of the payment goes to each order. One payment can settle several.',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => PaymentAllocationDto)
  allocations!: PaymentAllocationDto[];
}

export class RejectionDto {
  @ApiProperty({ maxLength: 500 })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;
}

class MovementCorrectionBase {
  @ApiProperty({
    format: 'uuid',
    description: 'The movement as listed: its batch, transfer or row id.',
  })
  @IsUUID()
  movementId!: string;
  @ApiProperty({ enum: ['CANCELLED', 'DELETED'] })
  @IsIn(['CANCELLED', 'DELETED'])
  state!: 'CANCELLED' | 'DELETED';
}

// The body is the movement that puts the stock back.
export class StockInCorrectionDto extends MovementCorrectionBase {
  @ValidateNested()
  @Type(() => StockInBatchDto)
  body!: StockInBatchDto;
}
export class StockOutCorrectionDto extends MovementCorrectionBase {
  @ValidateNested()
  @Type(() => StockOutBatchDto)
  body!: StockOutBatchDto;
}
export class StockTransferCorrectionDto extends MovementCorrectionBase {
  @ValidateNested()
  @Type(() => StockTransferBatchDto)
  body!: StockTransferBatchDto;
}
export class StockAdjustmentCorrectionDto extends MovementCorrectionBase {
  @ValidateNested()
  @Type(() => StockAdjustmentBatchDto)
  body!: StockAdjustmentBatchDto;
}

export class PurchaseInvoiceLineDto {
  @ApiProperty({ format: 'uuid', description: 'A line of the purchase order.' })
  @IsUUID()
  lineId!: string;
  @ApiProperty({ type: String, example: '100', description: 'Units charged on this invoice.' })
  @Transform(decimal)
  @IsDecimal({ decimal_digits: '0,4', force_decimal: false })
  @Matches(POSITIVE_QUANTITY)
  quantity!: string;
  @ApiProperty({ type: String, example: '1.0000', description: 'Price per unit on the invoice.' })
  @Transform(decimal)
  @IsDecimal({ decimal_digits: '0,4', force_decimal: false })
  @Matches(QUANTITY)
  unitCost!: string;
}

export class PurchaseInvoiceDto {
  @ApiProperty({ maxLength: 100, description: "The supplier's invoice number." })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  number!: string;
  @ApiProperty({ example: '2026-11-15' })
  @Matches(DATE_ONLY, { message: 'invoiceDate must be a date in YYYY-MM-DD format' })
  invoiceDate!: string;
  @ApiProperty({ required: false, nullable: true, type: String, example: '2026-12-15' })
  @IsOptional()
  @Matches(DATE_ONLY, { message: 'dueDate must be a date in YYYY-MM-DD format' })
  dueDate?: string | null;
  @ApiProperty({ required: false, nullable: true, type: String, maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string | null;
  @batchLines(PurchaseInvoiceLineDto)
  lines!: PurchaseInvoiceLineDto[];
}

// ---- Transfer orders ----

export class TransferOrderLineDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  itemId!: string;
  @ApiProperty({ required: false, nullable: true, type: String, maxLength: 100 })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, 100)
  variant?: string | null;
  @ApiProperty({ type: String, example: '100' })
  @Transform(decimal)
  @IsDecimal({ decimal_digits: '0,4', force_decimal: false })
  @Matches(POSITIVE_QUANTITY)
  quantity!: string;
}

export class TransferOrderDto {
  @ApiProperty({
    required: false,
    nullable: true,
    type: String,
    maxLength: 64,
    description: 'Generated when left out.',
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, 64)
  reference?: string | null;
  @ApiProperty({ example: '2026-11-24' })
  @Matches(DATE_ONLY, { message: 'transferDate must be a date in YYYY-MM-DD format' })
  transferDate!: string;
  @ApiProperty({ format: 'uuid', description: 'The warehouse the stock is sent from.' })
  @IsUUID()
  sourceLocationId!: string;
  @ApiProperty({ format: 'uuid', description: 'The warehouse the stock is sent to.' })
  @IsUUID()
  destinationLocationId!: string;
  @ApiProperty({ required: false, nullable: true, type: String, maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string | null;
  @batchLines(TransferOrderLineDto)
  lines!: TransferOrderLineDto[];
}

export class DispatchLineDto {
  @ApiProperty({ format: 'uuid', description: 'A line of the transfer order.' })
  @IsUUID()
  lineId!: string;
  @ApiProperty({
    type: String,
    example: '60',
    description: 'Units sent now. Cannot exceed what is requested and not yet dispatched.',
  })
  @Transform(decimal)
  @IsDecimal({ decimal_digits: '0,4', force_decimal: false })
  @Matches(POSITIVE_QUANTITY)
  quantity!: string;
  @lotIdField(
    'Send this batch/lot. Without one, batches are drawn earliest expiry first, then stock with no batch.',
  )
  lotId?: string | null;
}

export class DispatchTransferDto {
  @ApiProperty({ example: '2026-11-24' })
  @Matches(DATE_ONLY, { message: 'dispatchDate must be a date in YYYY-MM-DD format' })
  dispatchDate!: string;
  @ApiProperty({ required: false, nullable: true, type: String, maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string | null;
  @batchLines(DispatchLineDto)
  lines!: DispatchLineDto[];
}

export class ReceiveTransferLineDto {
  @ApiProperty({ format: 'uuid', description: 'A line of the transfer order.' })
  @IsUUID()
  lineId!: string;
  @ApiProperty({ type: String, example: '90', description: 'Units that arrived in good order.' })
  @Transform(decimal)
  @IsDecimal({ decimal_digits: '0,4', force_decimal: false })
  @Matches(QUANTITY)
  receivedQuantity!: string;
  @ApiProperty({
    required: false,
    type: String,
    example: '6',
    description:
      'Units that arrived damaged. They are received and then written off with a stock adjustment (reason Damage) at the destination.',
  })
  @IsOptional()
  @Transform(decimal)
  @IsDecimal({ decimal_digits: '0,4', force_decimal: false })
  @Matches(QUANTITY)
  damagedQuantity?: string;
  @ApiProperty({
    required: false,
    type: String,
    example: '4',
    description:
      'Units that did not arrive. They are written off with a stock adjustment (reason Loss) at the destination. Received, damaged and missing together cannot exceed what was dispatched and not yet accounted for.',
  })
  @IsOptional()
  @Transform(decimal)
  @IsDecimal({ decimal_digits: '0,4', force_decimal: false })
  @Matches(QUANTITY)
  missingQuantity?: string;
}

export class ReceiveTransferDto {
  @ApiProperty({ example: '2026-11-25' })
  @Matches(DATE_ONLY, { message: 'receiveDate must be a date in YYYY-MM-DD format' })
  receiveDate!: string;
  @ApiProperty({ required: false, nullable: true, type: String, maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string | null;
  @batchLines(ReceiveTransferLineDto)
  lines!: ReceiveTransferLineDto[];
}
