-- A purchase item can create at most one received-stock movement.
CREATE UNIQUE INDEX IF NOT EXISTS idx_stock_movements_purchase_item_received
ON stock_movements(purchase_item_id)
WHERE purchase_item_id IS NOT NULL AND movement_type='purchase_received';
