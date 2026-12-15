-- Fail on inconsistent existing data; never infer a payment or release a copy.
ALTER TABLE orders ADD CONSTRAINT orders_status_payment_consistent CHECK (
  (status = 'pending' AND payment_status = 'pending') OR
  (status IN ('confirmed', 'completed') AND payment_status = 'paid') OR
  (status = 'cancelled' AND payment_status IN ('failed', 'refunded'))
);

DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM listings l
    LEFT JOIN orders o ON o.listing_id = l.id
      AND o.status IN ('pending', 'confirmed', 'completed')
    WHERE (
      (l.status IN ('available', 'removed') AND o.id IS NULL) OR
      (l.status = 'reserved' AND o.status = 'pending') OR
      (l.status = 'sold' AND o.status IN ('confirmed', 'completed'))
    ) IS NOT TRUE
  ) THEN
    RAISE EXCEPTION 'Listing/order states need review before migration 007'
      USING ERRCODE = '23514';
  END IF;
END $$;

CREATE FUNCTION check_listing_order_state() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  copy_id UUID;
  copy_status TEXT;
  active_status TEXT;
BEGIN
  IF TG_TABLE_NAME = 'listings' THEN
    copy_id := NEW.id;
  ELSIF TG_OP = 'DELETE' THEN
    copy_id := OLD.listing_id;
  ELSE
    copy_id := NEW.listing_id;
  END IF;

  -- Serialize even writes that bypass the services' listing-first lock order.
  SELECT status INTO copy_status FROM listings WHERE id = copy_id FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT status INTO active_status FROM orders WHERE listing_id = copy_id
    AND status IN ('pending', 'confirmed', 'completed');

  IF ((copy_status IN ('available', 'removed') AND active_status IS NULL) OR
      (copy_status = 'reserved' AND active_status = 'pending') OR
      (copy_status = 'sold' AND active_status IN ('confirmed', 'completed'))) IS NOT TRUE THEN
    RAISE EXCEPTION 'Listing availability must match its active order'
      USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END $$;

-- Both rows may change in either order within a transaction. Check their final
-- stored state at commit, rather than the intermediate NEW trigger records.
CREATE CONSTRAINT TRIGGER orders_listing_state
  AFTER INSERT OR UPDATE OR DELETE ON orders
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_listing_order_state();
CREATE CONSTRAINT TRIGGER listings_order_state
  AFTER INSERT OR UPDATE ON listings
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_listing_order_state();
