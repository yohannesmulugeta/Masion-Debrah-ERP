-- Exercise the release policies without retaining records or changing the
-- shared-testing switch outside this transaction.
BEGIN;
SET LOCAL plpgsql.check_asserts = on;

INSERT INTO auth.users (id, email) VALUES
  ('a0000000-0000-0000-0000-000000006001', 'release-test-sales@example.invalid'),
  ('a0000000-0000-0000-0000-000000006002', 'release-test-stock@example.invalid');
INSERT INTO public.staff_profiles (id, email, full_name, role) VALUES
  ('a0000000-0000-0000-0000-000000006001', 'release-test-sales@example.invalid', 'Release test sales', 'showroom_sales'),
  ('a0000000-0000-0000-0000-000000006002', 'release-test-stock@example.invalid', 'Release test stock', 'stock_clerk');
INSERT INTO public.products (id, sku, name, local_price, is_active)
VALUES ('b0000000-0000-0000-0000-000000006001', 'RELEASE-ACCESS-TEST', 'Release test furniture', 100, true);

UPDATE erp_testing.access_control SET enabled = true WHERE singleton;
SET LOCAL ROLE anon;
DO $$
DECLARE showroom uuid; purchase uuid;
BEGIN
  SELECT id INTO STRICT showroom FROM public.locations WHERE code = 'SR-1';
  PERFORM public.erp_quote_create('b0000000-0000-0000-0000-000000006002', 'Test customer', '000', showroom,
    (now() AT TIME ZONE 'Africa/Addis_Ababa')::date + 1, '', '',
    '[{"product_id":"b0000000-0000-0000-0000-000000006001","quantity":1}]');
  ASSERT EXISTS (SELECT 1 FROM public.erp_quotations WHERE id = 'b0000000-0000-0000-0000-000000006002');
  purchase := public.erp_create_supplier_purchase('RELEASE-ACCESS-TEST', 'Test supplier',
    'b0000000-0000-0000-0000-000000006001', 2, 50, '');
  ASSERT EXISTS (SELECT 1 FROM public.erp_supplier_purchases WHERE id = purchase);
  ASSERT NOT has_table_privilege('anon', 'public.erp_quotations', 'INSERT');
END $$;

RESET ROLE;
UPDATE erp_testing.access_control SET enabled = false WHERE singleton;
SET LOCAL ROLE anon;
DO $$
BEGIN
  ASSERT NOT EXISTS (SELECT 1 FROM public.erp_quotations WHERE id = 'b0000000-0000-0000-0000-000000006002');
  ASSERT NOT EXISTS (SELECT 1 FROM public.erp_supplier_purchases WHERE reference = 'RELEASE-ACCESS-TEST');
  BEGIN
    PERFORM public.erp_receive_supplier_purchase(gen_random_uuid());
    RAISE EXCEPTION 'Anonymous supplier receipt was accepted';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%authorized operator%' THEN RAISE; END IF;
  END;
END $$;

RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000006001', true);
DO $$
BEGIN
  ASSERT EXISTS (SELECT 1 FROM public.erp_quotations WHERE id = 'b0000000-0000-0000-0000-000000006002');
  BEGIN
    PERFORM public.erp_create_supplier_purchase('RELEASE-FORBIDDEN', 'Test supplier',
      'b0000000-0000-0000-0000-000000006001', 1, 50, '');
    RAISE EXCEPTION 'Sales role was allowed to create a supplier purchase';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE '%authorized operator%' THEN RAISE; END IF;
  END;
END $$;

SELECT set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000006002', true);
DO $$
DECLARE purchase uuid;
BEGIN
  purchase := public.erp_create_supplier_purchase('RELEASE-STOCK-TEST', 'Test supplier',
    'b0000000-0000-0000-0000-000000006001', 1, 50, '');
  PERFORM public.erp_receive_supplier_purchase(purchase);
  ASSERT EXISTS (SELECT 1 FROM public.erp_supplier_purchases WHERE id = purchase AND receipt_movement_id IS NOT NULL);
END $$;

RESET ROLE;
ROLLBACK;
