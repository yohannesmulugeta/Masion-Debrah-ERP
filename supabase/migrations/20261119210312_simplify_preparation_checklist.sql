-- One preparation form, using the established inspection and packing transitions.
-- New execution rights are enabled only by the disposable review fixture.
CREATE OR REPLACE FUNCTION public.erp_check_and_pack(p_id uuid,p_quantity integer,p_checks jsonb,p_notes text,p_reference text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b public.erp_preparations%ROWTYPE; passed boolean;
BEGIN
  PERFORM maison_workflow.authorize('stock_clerk');
  PERFORM 1 FROM public.sales_orders o JOIN public.erp_preparations p ON p.order_id=o.id WHERE p.id=p_id FOR UPDATE OF o;
  SELECT * INTO STRICT b FROM public.erp_preparations WHERE id=p_id FOR UPDATE;
  IF p_quantity IS DISTINCT FROM b.quantity THEN RAISE EXCEPTION 'Check the exact quantity in this preparation batch'; END IF;
  IF b.stage='ready' THEN RETURN b.id; END IF;
  IF b.stage NOT IN ('picking','inspection_failed','inspected') THEN RAISE EXCEPTION 'This batch is no longer awaiting preparation'; END IF;
  passed := coalesce(p_checks @> '{"product":true,"quantity":true,"condition":true,"packaging":true}',false);
  IF b.stage='inspected' AND NOT passed THEN RAISE EXCEPTION 'Withdraw this inspected batch if it needs further review'; END IF;
  IF b.stage<>'inspected' THEN
    PERFORM public.erp_prepare_batch(p_id,'inspect',coalesce(p_checks,'{}') || jsonb_build_object('notes',p_notes));
  END IF;
  IF passed THEN
    PERFORM public.erp_prepare_batch(p_id,'pack',jsonb_build_object('quantity',p_quantity,'notes',p_notes,'reference',p_reference));
  END IF;
  RETURN p_id;
END; $$;
REVOKE ALL ON FUNCTION public.erp_check_and_pack(uuid,integer,jsonb,text,text) FROM PUBLIC,anon,authenticated;
