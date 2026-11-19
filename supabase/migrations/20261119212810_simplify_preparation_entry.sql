-- Allocate the exact partial batch and save its checklist from one staff form.
-- Established RPCs retain all payment, quantity, stock and transition checks.
CREATE FUNCTION public.erp_prepare_order_batch(p_id uuid,p_line uuid,p_source uuid,p_quantity integer,
 p_address text,p_recipient text,p_phone text,p_checks jsonb,p_notes text,p_reference text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM maison_workflow.authorize('stock_clerk');
 PERFORM public.erp_pick_batch(p_id,p_line,p_source,p_quantity,p_address,p_recipient,p_phone);
 RETURN public.erp_check_and_pack(p_id,p_quantity,p_checks,p_notes,p_reference);
END; $$;
REVOKE ALL ON FUNCTION public.erp_prepare_order_batch(uuid,uuid,uuid,integer,text,text,text,jsonb,text,text)
 FROM PUBLIC,anon,authenticated;
