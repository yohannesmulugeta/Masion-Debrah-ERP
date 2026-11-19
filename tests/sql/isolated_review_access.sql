-- Run only on a disposable loopback database. The operator must explicitly
-- mark this database in their local session before including this file.
BEGIN;
DO $$ BEGIN
 IF current_setting('maison.disposable_review',true) IS DISTINCT FROM 'yes' OR
    NOT coalesce(inet_client_addr() IS NULL OR inet_client_addr() <<= '127.0.0.0/8'::inet OR inet_client_addr()='::1'::inet,false)
 THEN RAISE EXCEPTION 'Use a local socket or loopback disposable database for review'; END IF;
END $$;
DO $$
DECLARE t text; f regprocedure;
BEGIN
 FOREACH t IN ARRAY ARRAY['erp_quotations','erp_quote_lines','erp_transfer_requests','erp_preparations','erp_workflow_issues','audit_events'] LOOP
   EXECUTE format('GRANT SELECT ON public.%I TO anon',t);
   IF NOT EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=t AND policyname='isolated_workflow_review') THEN
     EXECUTE format('CREATE POLICY isolated_workflow_review ON public.%I FOR SELECT TO anon USING ((SELECT erp_testing.is_enabled()))',t);
   END IF;
 END LOOP;
 FOR f IN SELECT oid::regprocedure FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN
 ('erp_prepare_order_batch','erp_check_and_pack','erp_quote_create','erp_quote_decide','erp_convert_quotation','erp_transfer_request','erp_transfer_decide','erp_pick_batch','erp_prepare_batch','erp_sign_prepared','erp_flag_issue','erp_resolve_issue')
 LOOP EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO anon',f); END LOOP;
END $$;
NOTIFY pgrst,'reload schema';
COMMIT;
