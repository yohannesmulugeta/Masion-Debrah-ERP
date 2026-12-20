-- Release the reviewed workflows through the existing staff and temporary
-- shared-testing access model. Table writes stay inside the workflow RPCs.
DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'erp_quotations', 'erp_quote_lines', 'erp_transfer_requests',
    'erp_preparations', 'erp_workflow_issues'
  ] LOOP
    EXECUTE format('GRANT SELECT ON public.%I TO anon, authenticated', table_name);
    EXECUTE format('CREATE POLICY "Active staff read workflow records" ON public.%I FOR SELECT TO authenticated USING ((SELECT public.current_staff_role()) IS NOT NULL)', table_name);
    EXECUTE format('CREATE POLICY "Temporary shared workflow testing reads" ON public.%I FOR SELECT TO anon, authenticated USING ((SELECT erp_testing.is_enabled()))', table_name);
  END LOOP;
END $$;

-- Preserve the existing manager/admin audit policy for normal staff access.
GRANT SELECT ON public.audit_events TO anon, authenticated;
CREATE POLICY "Temporary shared workflow audit reads" ON public.audit_events
  FOR SELECT TO anon, authenticated USING ((SELECT erp_testing.is_enabled()));

GRANT EXECUTE ON FUNCTION
  public.erp_quote_create(uuid,text,text,uuid,date,text,text,jsonb),
  public.erp_quote_decide(uuid,text),
  public.erp_convert_quotation(uuid,jsonb),
  public.erp_transfer_request(uuid,text,uuid,uuid,uuid,integer,text,text,text),
  public.erp_transfer_decide(uuid,text,integer,text),
  public.erp_pick_batch(uuid,uuid,uuid,integer,text,text,text),
  public.erp_prepare_batch(uuid,text,jsonb),
  public.erp_sign_prepared(uuid,text,text,text,text,text,text),
  public.erp_check_and_pack(uuid,integer,jsonb,text,text),
  public.erp_prepare_order_batch(uuid,uuid,uuid,integer,text,text,text,jsonb,text,text),
  public.erp_flag_issue(uuid,text,text,text),
  public.erp_resolve_issue(uuid,text)
TO anon, authenticated;

-- Supplier stock mutations use the same role checks as warehouse receipts and
-- transfers. The existing read policy remains available to active staff.
CREATE OR REPLACE FUNCTION public.erp_create_supplier_purchase(p_reference text, p_supplier text, p_product uuid,
  p_quantity integer, p_unit_cost numeric, p_note text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid := maison_workflow.authorize('stock_clerk'); purchase_id uuid;
BEGIN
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

CREATE OR REPLACE FUNCTION public.erp_receive_supplier_purchase(p_purchase uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid := maison_workflow.authorize('stock_clerk'); purchase public.erp_supplier_purchases%ROWTYPE; warehouse uuid; movement uuid;
BEGIN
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

CREATE OR REPLACE FUNCTION public.erp_adjust_supplier_purchase_cost(p_purchase uuid, p_cost numeric, p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid := maison_workflow.authorize('stock_clerk'); purchase public.erp_supplier_purchases%ROWTYPE;
BEGIN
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

CREATE OR REPLACE FUNCTION public.erp_return_supplier_purchase(p_purchase uuid, p_reference text, p_quantity integer,
  p_reason text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid := maison_workflow.authorize('stock_clerk'); purchase public.erp_supplier_purchases%ROWTYPE;
  warehouse uuid; movement uuid; available integer;
BEGIN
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
  VALUES (purchase.product_id, warehouse, 'supplier_return', p_quantity, btrim(p_reference), btrim(p_reason), actor, purchase.supplier_name)
  RETURNING id INTO movement;
  UPDATE public.stock_balances SET sellable_on_hand = sellable_on_hand - p_quantity, updated_at = now()
    WHERE product_id = purchase.product_id AND location_id = warehouse;
  UPDATE public.erp_supplier_purchases SET returned_quantity = returned_quantity + p_quantity WHERE id = p_purchase;
  INSERT INTO public.erp_supplier_returns(purchase_id, reference, quantity, reason, movement_id, created_by)
  VALUES (p_purchase, btrim(p_reference), p_quantity, btrim(p_reason), movement, actor);
  RETURN movement;
END;
$$;

NOTIFY pgrst, 'reload schema';
