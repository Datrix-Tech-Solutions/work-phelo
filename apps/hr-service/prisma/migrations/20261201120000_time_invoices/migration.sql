-- CreateTable
CREATE TABLE "hr"."TimeInvoice" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "clientName" TEXT NOT NULL,
    "clientSource" "hr"."ProjectClientSource" NOT NULL,
    "issueDate" DATE NOT NULL,
    "dueDate" DATE NOT NULL,
    "currency" TEXT NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "transactionId" TEXT,
    "state" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TimeInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."TimeInvoiceLine" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "programmeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "amount" DECIMAL(15,2) NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "TimeInvoiceLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TimeInvoice_tenantId_clientId_idx" ON "hr"."TimeInvoice"("tenantId", "clientId");

-- CreateIndex
CREATE INDEX "TimeInvoice_tenantId_transactionId_idx" ON "hr"."TimeInvoice"("tenantId", "transactionId");

-- CreateIndex
CREATE UNIQUE INDEX "TimeInvoice_tenantId_number_key" ON "hr"."TimeInvoice"("tenantId", "number");

-- CreateIndex
CREATE INDEX "TimeInvoiceLine_invoiceId_idx" ON "hr"."TimeInvoiceLine"("invoiceId");

-- CreateIndex
CREATE INDEX "TimeInvoiceLine_tenantId_programmeId_idx" ON "hr"."TimeInvoiceLine"("tenantId", "programmeId");

-- AddForeignKey
ALTER TABLE "hr"."TimeInvoiceLine" ADD CONSTRAINT "TimeInvoiceLine_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "hr"."TimeInvoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."TimeInvoiceLine" ADD CONSTRAINT "TimeInvoiceLine_programmeId_fkey" FOREIGN KEY ("programmeId") REFERENCES "hr"."TimeProgramme"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

