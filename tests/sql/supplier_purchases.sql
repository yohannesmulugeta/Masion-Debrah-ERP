DO $$
DECLARE
  product uuid;
  purchase uuid;
  receipt uuid;
  second_receipt uuid;
  warehouse uuid;
  before_stock integer;
  after_stock integer;
  reference text := 'local-purchase-' || substr(gen_random_uuid()::text, 1, 12);
BEGIN
  -- A handled exception rolls back all synthetic records in this inner block.
  BEGIN
  INSERT INTO public.products(sku, name, category, is_active)
  VALUES (reference, 'Local purchase test furniture', 'Furniture', false)
  RETURNING id INTO product;
  SELECT id INTO warehouse FROM public.locations WHERE code = 'WH';
  SELECT coalesce((SELECT sellable_on_hand FROM public.stock_balances
    WHERE product_id = product AND location_id = warehouse), 0) INTO before_stock;
  purchase := public.erp_create_supplier_purchase(reference, 'Test source', product, 4, 125.00, 'Local check');
  receipt := public.erp_receive_supplier_purchase(purchase);
  second_receipt := public.erp_receive_supplier_purchase(purchase);
  IF receipt <> second_receipt THEN RAISE EXCEPTION 'Receipt retry created another movement'; END IF;
  SELECT sellable_on_hand INTO after_stock FROM public.stock_balances
    WHERE product_id = product AND location_id = warehouse;
  IF after_stock <> before_stock + 4 THEN RAISE EXCEPTION 'Receipt stock mismatch'; END IF;
  PERFORM public.erp_adjust_supplier_purchase_cost(purchase, 130.00, 'Revised invoice');
  IF NOT EXISTS (SELECT 1 FROM public.erp_purchase_cost_changes WHERE purchase_id = purchase
    AND previous_cost = 125.00 AND new_cost = 130.00) THEN RAISE EXCEPTION 'Cost change missing'; END IF;
  PERFORM public.erp_return_supplier_purchase(purchase, reference || '-return', 2, 'Damaged by supplier');
  SELECT sellable_on_hand INTO after_stock FROM public.stock_balances
    WHERE product_id = product AND location_id = warehouse;
  IF after_stock <> before_stock + 2 THEN RAISE EXCEPTION 'Return stock mismatch'; END IF;
  BEGIN
    PERFORM public.erp_return_supplier_purchase(purchase, reference || '-excess', 3, 'Excess return');
    RAISE EXCEPTION 'Excess return was accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM = 'Excess return was accepted' THEN RAISE; END IF;
  END;
  RAISE EXCEPTION 'ROLLBACK_SUPPLIER_TEST';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'ROLLBACK_SUPPLIER_TEST' THEN RAISE; END IF;
  END;
END;
$$;
