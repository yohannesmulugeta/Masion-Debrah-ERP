-- Disposable database only, with isolated_review_access.sql enabled.
BEGIN;
DO $$ BEGIN
 IF current_setting('maison.disposable_review',true) IS DISTINCT FROM 'yes' THEN RAISE EXCEPTION 'Disposable review database required'; END IF;
END $$;
SET LOCAL ROLE anon;
SET LOCAL plpgsql.check_asserts=on;
DO $test$
DECLARE p uuid; wh uuid; sr uuid; ord uuid; line uuid; b uuid:=gen_random_uuid(); checks jsonb:='{"product":true,"quantity":true,"condition":true,"packaging":true}';
BEGIN
 SELECT id INTO wh FROM public.locations WHERE code='WH';
 SELECT id INTO sr FROM public.locations WHERE code='SR-1';
 p:=public.erp_create_catalogue_draft('SIMPLE-CHECK','Simple checklist chair','Chair','','');
 PERFORM public.erp_review_product(p,'Simple checklist chair','Chair','',100,true,'Disposable approval');
 PERFORM public.erp_receive_warehouse(p,3,'SIMPLE-RECEIPT','Maison Debrah','','','');
 ord:=public.erp_create_order('Simple checklist customer','000',sr,jsonb_build_array(jsonb_build_object('product_id',p,'quantity',2)),'Test destination');
 SELECT id INTO line FROM public.sales_order_lines WHERE order_id=ord;
 BEGIN PERFORM public.erp_pick_batch(b,line,wh,1,'Test destination','Recipient','000');
   RAISE EXCEPTION 'Unpaid picking unexpectedly passed';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Finance must clear%' THEN RAISE; END IF; END;
 PERFORM public.erp_record_payment(ord,200,'cash','SIMPLE-PAYMENT');
 PERFORM public.erp_pick_batch(b,line,wh,1,'Test destination','Recipient','000');
 BEGIN PERFORM public.erp_check_and_pack(b,2,checks,'Test','');
   RAISE EXCEPTION 'Wrong batch quantity unexpectedly passed';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Check the exact quantity%' THEN RAISE; END IF; END;
 ASSERT (SELECT stage='picking' FROM public.erp_preparations WHERE id=b);
 PERFORM public.erp_check_and_pack(b,1,'{"product":true,"quantity":true}','Damaged packaging','');
 ASSERT (SELECT stage='inspection_failed' AND packed_at IS NULL FROM public.erp_preparations WHERE id=b);
 ASSERT (SELECT sellable_on_hand=3 FROM public.stock_balances WHERE product_id=p AND location_id=wh);
 PERFORM public.erp_check_and_pack(b,1,checks,'Repacked','SIMPLE-PACK');
 ASSERT (SELECT stage='ready' AND packed_quantity=1 AND packed_at IS NOT NULL FROM public.erp_preparations WHERE id=b);
 PERFORM public.erp_check_and_pack(b,1,checks,'Repacked','SIMPLE-PACK');
 ASSERT (SELECT count(*)=1 FROM public.audit_events WHERE entity_id=b AND action='PREPARATION_READY');
 ASSERT (SELECT sellable_on_hand=3 AND active_reserved=0 FROM public.stock_balances WHERE product_id=p AND location_id=wh);
 ASSERT NOT EXISTS(SELECT 1 FROM public.deliveries WHERE order_id=ord);
 b:=gen_random_uuid();
 PERFORM public.erp_pick_batch(b,line,wh,1,'Test destination','Recipient','000');
 PERFORM public.erp_prepare_batch(b,'inspect',checks);
 PERFORM public.erp_check_and_pack(b,1,checks,'Previously inspected','SIMPLE-PACK-2');
 ASSERT (SELECT stage='ready' FROM public.erp_preparations WHERE id=b);
 ord:=public.erp_create_order('Single form customer','000',sr,jsonb_build_array(jsonb_build_object('product_id',p,'quantity',1)),'Test destination');
 PERFORM public.erp_record_payment(ord,100,'cash','SIMPLE-ENTRY-PAY');
 SELECT id INTO line FROM public.sales_order_lines WHERE order_id=ord;
 b:=gen_random_uuid();
 BEGIN PERFORM public.erp_prepare_order_batch(b,line,wh,1,'Test destination','Recipient','000','{}','','');
   RAISE EXCEPTION 'Incomplete check without reason unexpectedly passed';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Explain the failed inspection%' THEN RAISE; END IF; END;
 ASSERT NOT EXISTS(SELECT 1 FROM public.erp_preparations WHERE id=b);
 PERFORM public.erp_prepare_order_batch(b,line,wh,1,'Test destination','Recipient','000',checks,'Checked','SIMPLE-ENTRY');
 ASSERT (SELECT stage='ready' FROM public.erp_preparations WHERE id=b);
 PERFORM public.erp_prepare_order_batch(b,line,wh,1,'Test destination','Recipient','000',checks,'Checked','SIMPLE-ENTRY');
 ASSERT (SELECT count(*)=1 FROM public.audit_events WHERE entity_id=b AND action='PICKING_STARTED');
 ASSERT (SELECT count(*)=1 FROM public.audit_events WHERE entity_id=b AND action='PREPARATION_READY');
 ASSERT (SELECT sellable_on_hand=3 FROM public.stock_balances WHERE product_id=p AND location_id=wh);
END $test$;
RESET ROLE;
UPDATE erp_testing.access_control SET enabled=false WHERE singleton;
SET LOCAL ROLE anon;
DO $guard$
BEGIN
 BEGIN
  PERFORM public.erp_prepare_order_batch(gen_random_uuid(),NULL,NULL,1,'Test','Recipient','000','{}','','');
  RAISE EXCEPTION 'Anonymous preparation escaped the testing switch';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM<>'This workflow requires an authorized operator' THEN RAISE; END IF;
 END;
END $guard$;
ROLLBACK;
