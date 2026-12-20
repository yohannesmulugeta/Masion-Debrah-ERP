-- Supplier purchases are one product per reference. Receiving posts stock once.
ALTER TYPE public.movement_type ADD VALUE IF NOT EXISTS 'supplier_return';

CREATE TABLE public.erp_supplier_purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference text NOT NULL UNIQUE CHECK (length(btrim(reference)) > 0),
  supplier_name text NOT NULL CHECK (length(btrim(supplier_name)) > 0),
  product_id uuid NOT NULL REFERENCES public.products(id),
  quantity integer NOT NULL CHECK (quantity > 0),
  unit_cost numeric(12,2) NOT NULL CHECK (unit_cost >= 0),
  note text NOT NULL DEFAULT '',
  receipt_movement_id uuid UNIQUE REFERENCES public.stock_movements(id),
  returned_quantity integer NOT NULL DEFAULT 0 CHECK (returned_quantity >= 0 AND returned_quantity <= quantity),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES public.staff_profiles(id),
  CONSTRAINT returns_require_receipt CHECK (returned_quantity = 0 OR receipt_movement_id IS NOT NULL)
);

CREATE TABLE public.erp_purchase_cost_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_id uuid NOT NULL REFERENCES public.erp_supplier_purchases(id),
  previous_cost numeric(12,2) NOT NULL,
  new_cost numeric(12,2) NOT NULL CHECK (new_cost >= 0),
  reason text NOT NULL CHECK (length(btrim(reason)) > 0),
  changed_at timestamptz NOT NULL DEFAULT now(),
  changed_by uuid REFERENCES public.staff_profiles(id)
);

CREATE TABLE public.erp_supplier_returns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_id uuid NOT NULL REFERENCES public.erp_supplier_purchases(id),
  reference text NOT NULL UNIQUE CHECK (length(btrim(reference)) > 0),
  quantity integer NOT NULL CHECK (quantity > 0),
  reason text NOT NULL CHECK (length(btrim(reason)) > 0),
  movement_id uuid NOT NULL UNIQUE REFERENCES public.stock_movements(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES public.staff_profiles(id)
);

ALTER TABLE public.erp_supplier_purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.erp_purchase_cost_changes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.erp_supplier_returns ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.erp_supplier_purchases, public.erp_purchase_cost_changes, public.erp_supplier_returns TO anon, authenticated;
CREATE FUNCTION public.erp_can_read_supplier_purchases() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT (SELECT erp_testing.is_enabled()) OR EXISTS
    (SELECT 1 FROM public.staff_profiles WHERE id = auth.uid() AND is_active);
$$;
REVOKE ALL ON FUNCTION public.erp_can_read_supplier_purchases() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.erp_can_read_supplier_purchases() TO anon, authenticated;
CREATE POLICY "Staff read supplier purchases" ON public.erp_supplier_purchases FOR SELECT TO anon, authenticated
  USING ((SELECT public.erp_can_read_supplier_purchases()));
CREATE POLICY "Staff read purchase cost changes" ON public.erp_purchase_cost_changes FOR SELECT TO anon, authenticated
  USING ((SELECT public.erp_can_read_supplier_purchases()));
CREATE POLICY "Staff read supplier returns" ON public.erp_supplier_returns FOR SELECT TO anon, authenticated
  USING ((SELECT public.erp_can_read_supplier_purchases()));

CREATE FUNCTION public.erp_create_supplier_purchase(p_reference text, p_supplier text, p_product uuid,
  p_quantity integer, p_unit_cost numeric, p_note text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid := erp_testing.actor(); purchase_id uuid;
BEGIN
  IF actor IS NULL OR NOT public.erp_can_read_supplier_purchases() THEN RAISE EXCEPTION 'Active staff session required'; END IF;
  IF nullif(btrim(p_reference), '') IS NULL OR nullif(btrim(p_supplier), '') IS NULL
    OR p_quantity IS NULL OR p_quantity <= 0 OR p_unit_cost IS NULL OR p_unit_cost < 0 THEN
    RAISE EXCEPTION 'Enter supplier, reference, positive quantity and cost';
  END IF;
  INSERT INTO public.erp_supplier_purchases(reference, supplier_name, product_id, quantity, unit_cost, note, created_by)
  VALUES (btrim(p_reference), btrim(p_supplier), p_product, p_quantity, p_unit_cost, coalesce(btrim(p_note), ''), actor)
  RETURNING id INTO purchase_id;
  RETURN purchase_id;
END;
$$;

CREATE FUNCTION public.erp_receive_supplier_purchase(p_purchase uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid := erp_testing.actor(); purchase public.erp_supplier_purchases%ROWTYPE; warehouse uuid; movement uuid;
BEGIN
  IF actor IS NULL OR NOT public.erp_can_read_supplier_purchases() THEN RAISE EXCEPTION 'Active staff session required'; END IF;
  SELECT * INTO purchase FROM public.erp_supplier_purchases WHERE id = p_purchase FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Purchase not found'; END IF;
  IF purchase.receipt_movement_id IS NOT NULL THEN RETURN purchase.receipt_movement_id; END IF;
  SELECT id INTO warehouse FROM public.locations WHERE code = 'WH' AND type = 'warehouse' AND is_active;
  IF warehouse IS NULL THEN RAISE EXCEPTION 'Warehouse is not configured'; END IF;
  INSERT INTO public.stock_movements(product_id, dest_location_id, movement_type, quantity, reference_no,
    reason, created_by, supplier_name)
  VALUES (purchase.product_id, warehouse, 'receipt', purchase.quantity, purchase.reference,
    'Supplier purchase receipt', actor, purchase.supplier_name) RETURNING id INTO movement;
  INSERT INTO public.stock_balances(product_id, location_id, sellable_on_hand)
  VALUES (purchase.product_id, warehouse, purchase.quantity)
  ON CONFLICT(product_id, location_id) DO UPDATE SET
    sellable_on_hand = public.stock_balances.sellable_on_hand + excluded.sellable_on_hand, updated_at = now();
  UPDATE public.erp_supplier_purchases SET receipt_movement_id = movement WHERE id = p_purchase;
  RETURN movement;
END;
$$;

CREATE FUNCTION public.erp_adjust_supplier_purchase_cost(p_purchase uuid, p_cost numeric, p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid := erp_testing.actor(); purchase public.erp_supplier_purchases%ROWTYPE;
BEGIN
  IF actor IS NULL OR NOT public.erp_can_read_supplier_purchases() THEN RAISE EXCEPTION 'Active staff session required'; END IF;
  IF p_cost IS NULL OR p_cost < 0 OR nullif(btrim(p_reason), '') IS NULL THEN
    RAISE EXCEPTION 'Enter a valid cost and change reason';
  END IF;
  SELECT * INTO purchase FROM public.erp_supplier_purchases WHERE id = p_purchase FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Purchase not found'; END IF;
  IF purchase.unit_cost = p_cost THEN RETURN; END IF;
  INSERT INTO public.erp_purchase_cost_changes(purchase_id, previous_cost, new_cost, reason, changed_by)
  VALUES (p_purchase, purchase.unit_cost, p_cost, btrim(p_reason), actor);
  UPDATE public.erp_supplier_purchases SET unit_cost = p_cost WHERE id = p_purchase;
END;
$$;

CREATE FUNCTION public.erp_return_supplier_purchase(p_purchase uuid, p_reference text, p_quantity integer,
  p_reason text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid := erp_testing.actor(); purchase public.erp_supplier_purchases%ROWTYPE;
  warehouse uuid; movement uuid; available integer;
BEGIN
  IF actor IS NULL OR NOT public.erp_can_read_supplier_purchases() THEN RAISE EXCEPTION 'Active staff session required'; END IF;
  IF nullif(btrim(p_reference), '') IS NULL OR nullif(btrim(p_reason), '') IS NULL OR p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Enter return reference, quantity and reason';
  END IF;
  SELECT * INTO purchase FROM public.erp_supplier_purchases WHERE id = p_purchase FOR UPDATE;
  IF NOT FOUND OR purchase.receipt_movement_id IS NULL THEN RAISE EXCEPTION 'Receive the purchase before returning goods'; END IF;
  IF p_quantity > purchase.quantity - purchase.returned_quantity THEN RAISE EXCEPTION 'Return exceeds received quantity'; END IF;
  SELECT id INTO warehouse FROM public.locations WHERE code = 'WH' AND type = 'warehouse' AND is_active;
  SELECT sellable_on_hand - active_reserved INTO available FROM public.stock_balances
    WHERE product_id = purchase.product_id AND location_id = warehouse FOR UPDATE;
  IF coalesce(available, 0) < p_quantity THEN RAISE EXCEPTION 'Insufficient unreserved warehouse stock'; END IF;
  INSERT INTO public.stock_movements(product_id, source_location_id, movement_type, quantity, reference_no,
    reason, created_by, supplier_name)
  VALUES (purchase.product_id, warehouse, 'supplier_return', p_quantity, btrim(p_reference),
    btrim(p_reason), actor, purchase.supplier_name) RETURNING id INTO movement;
  UPDATE public.stock_balances SET sellable_on_hand = sellable_on_hand - p_quantity, updated_at = now()
    WHERE product_id = purchase.product_id AND location_id = warehouse;
  UPDATE public.erp_supplier_purchases SET returned_quantity = returned_quantity + p_quantity WHERE id = p_purchase;
  INSERT INTO public.erp_supplier_returns(purchase_id, reference, quantity, reason, movement_id, created_by)
  VALUES (p_purchase, btrim(p_reference), p_quantity, btrim(p_reason), movement, actor);
  RETURN movement;
END;
$$;

REVOKE ALL ON FUNCTION public.erp_create_supplier_purchase(text,text,uuid,integer,numeric,text),
  public.erp_receive_supplier_purchase(uuid), public.erp_adjust_supplier_purchase_cost(uuid,numeric,text),
  public.erp_return_supplier_purchase(uuid,text,integer,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.erp_create_supplier_purchase(text,text,uuid,integer,numeric,text),
  public.erp_receive_supplier_purchase(uuid), public.erp_adjust_supplier_purchase_cost(uuid,numeric,text),
  public.erp_return_supplier_purchase(uuid,text,integer,text) TO anon, authenticated;
