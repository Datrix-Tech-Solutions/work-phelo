-- Transfer-order movements are linked to their order by "stockTransferId", not the old
-- "transferId" pairing id, so the rule that every transfer row must be linked accepts either.
-- Every existing row already has a transferId, so none can fail the new rule.
ALTER TABLE "inventory"."StockMovement"
  DROP CONSTRAINT "StockMovement_transfer_link",
  ADD CONSTRAINT "StockMovement_transfer_link" CHECK
    ("type"::text NOT IN ('TRANSFER_OUT', 'TRANSFER_IN')
     OR "transferId" IS NOT NULL
     OR "stockTransferId" IS NOT NULL);
