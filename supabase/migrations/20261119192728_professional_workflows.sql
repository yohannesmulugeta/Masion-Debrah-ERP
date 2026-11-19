-- New records have no browser grants. The isolated review fixture enables its
-- own reviewer. Existing open-testing grants, policies and RPCs are untouched.
CREATE SCHEMA maison_workflow;
REVOKE ALL ON SCHEMA maison_workflow FROM PUBLIC, anon, authenticated;

CREATE TABLE public.erp_quotations (
  id uuid PRIMARY KEY, reference text NOT NULL UNIQUE,
  customer_name text NOT NULL, phone text NOT NULL, showroom_id uuid NOT NULL REFERENCES public.locations,
  created_at timestamptz NOT NULL DEFAULT now(), valid_until date NOT NULL,
  notes text NOT NULL, arrangements text NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sent','accepted','rejected','converted')),
  order_id uuid UNIQUE REFERENCES public.sales_orders,
  CHECK ((status = 'converted') = (order_id IS NOT NULL))
);
CREATE TABLE public.erp_quote_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), quote_id uuid NOT NULL REFERENCES public.erp_quotations,
  product_id uuid NOT NULL REFERENCES public.products, sku text NOT NULL, product_name text NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0), unit_price numeric(12,2) NOT NULL CHECK (unit_price > 0),
  available_at_quote integer NOT NULL, UNIQUE(quote_id, product_id)
);
CREATE TABLE public.erp_transfer_requests (
  id uuid PRIMARY KEY, reference text NOT NULL UNIQUE, product_id uuid NOT NULL REFERENCES public.products,
  source_id uuid NOT NULL REFERENCES public.locations, destination_id uuid NOT NULL REFERENCES public.locations,
  requested integer NOT NULL CHECK (requested > 0), reason text NOT NULL, notes text NOT NULL, responsible text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), approved integer CHECK (approved BETWEEN 1 AND requested),
  decision text NOT NULL DEFAULT 'pending' CHECK (decision IN ('pending','approved','rejected','cancelled')),
  decided_at timestamptz, decision_note text, test_decision boolean,
  transfer_id uuid UNIQUE REFERENCES public.erp_room_transfers, CHECK (source_id <> destination_id)
);
CREATE TABLE public.erp_preparations (
  id uuid PRIMARY KEY, order_id uuid NOT NULL REFERENCES public.sales_orders,
  line_id uuid NOT NULL REFERENCES public.sales_order_lines, source_id uuid NOT NULL REFERENCES public.locations,
  quantity integer NOT NULL CHECK(quantity > 0), address text NOT NULL, recipient text NOT NULL, phone text NOT NULL,
  stage text NOT NULL CHECK (stage IN ('picking','inspection_failed','inspected','ready','assigned','picked_up','releasing','dispatched','void')),
  created_at timestamptz NOT NULL DEFAULT now(), inspection_notes text, packed_at timestamptz, packing_notes text,
  packing_reference text, packed_quantity integer CHECK(packed_quantity = quantity),
  driver text, driver_phone text, vehicle text, planned_date date, delivery_notes text,
  pickup_at timestamptz, pickup_reference text, delivery_id uuid UNIQUE REFERENCES public.deliveries
);
CREATE INDEX erp_preparations_order ON public.erp_preparations(order_id);
CREATE INDEX erp_preparations_line ON public.erp_preparations(line_id);


CREATE FUNCTION maison_workflow.authorize(p_role public.staff_role) RETURNS uuid
LANGUAGE plpgsql STABLE SET search_path = '' AS $$
DECLARE actor uuid := erp_testing.actor();
BEGIN
  IF actor IS NULL OR NOT coalesce(erp_testing.workflow_role(p_role) IN ('admin','manager',p_role),false)
  THEN RAISE EXCEPTION 'This workflow requires an authorized operator'; END IF;
  RETURN actor;
END;
$$;
CREATE FUNCTION maison_workflow.log_event(p_action text,p_entity text,p_id uuid,p_info jsonb DEFAULT '{}')
RETURNS void LANGUAGE sql SET search_path = '' AS $$
  INSERT INTO public.audit_events(actor_id,action,entity_name,entity_id,new_values)
  VALUES (erp_testing.actor(),p_action,p_entity,p_id,p_info || jsonb_build_object('shared_test',erp_testing.is_enabled()));
$$;
CREATE FUNCTION maison_workflow.available(p_product uuid) RETURNS bigint LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT coalesce(sum(b.sellable_on_hand-b.active_reserved),0) FROM public.stock_balances b
  JOIN public.locations l ON l.id=b.location_id WHERE b.product_id=p_product AND l.is_active;
$$;

CREATE FUNCTION public.erp_quote_create(p_id uuid,p_customer text,p_phone text,p_showroom uuid,p_valid_until date,
  p_notes text,p_arrangements text,p_items jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE item jsonb; product public.products%ROWTYPE; prior public.erp_quotations%ROWTYPE;
BEGIN
  PERFORM maison_workflow.authorize('showroom_sales');
  PERFORM pg_advisory_xact_lock(hashtextextended('quote:'||p_id,0));
  SELECT * INTO prior FROM public.erp_quotations WHERE id=p_id;
  IF FOUND THEN
    IF (prior.customer_name,prior.phone,prior.showroom_id,prior.valid_until,prior.notes,prior.arrangements)
       IS NOT DISTINCT FROM (trim(p_customer),trim(p_phone),p_showroom,p_valid_until,trim(p_notes),trim(p_arrangements))
      AND (SELECT jsonb_agg(jsonb_build_object('product_id',product_id,'quantity',quantity) ORDER BY product_id) FROM public.erp_quote_lines WHERE quote_id=p_id)
        = (SELECT jsonb_agg(jsonb_build_object('product_id',(v->>'product_id')::uuid,'quantity',(v->>'quantity')::int) ORDER BY (v->>'product_id')::uuid) FROM jsonb_array_elements(p_items) v)
    THEN RETURN p_id; END IF;
    RAISE EXCEPTION 'This request already saved a different quotation. Refresh to review it';
  END IF;
  IF nullif(trim(p_customer),'') IS NULL OR nullif(trim(p_phone),'') IS NULL OR p_valid_until IS NULL
    OR p_valid_until < (now() AT TIME ZONE 'Africa/Addis_Ababa')::date OR NOT EXISTS
    (SELECT 1 FROM public.locations WHERE id=p_showroom AND is_active AND type='showroom') THEN
    RAISE EXCEPTION 'Enter the customer, phone, active showroom and a valid expiry date';
  END IF;
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items)=0 THEN
    RAISE EXCEPTION 'Choose at least one product'; END IF;
  INSERT INTO public.erp_quotations(id,reference,customer_name,phone,showroom_id,valid_until,notes,arrangements)
  VALUES(p_id,'QT-'||upper(left(p_id::text,8))||upper(right(p_id::text,4)),trim(p_customer),trim(p_phone),p_showroom,p_valid_until,trim(p_notes),trim(p_arrangements));
  FOR item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    SELECT * INTO product FROM public.products WHERE id=(item->>'product_id')::uuid AND is_active AND local_price>0 FOR SHARE;
    IF NOT FOUND OR coalesce((item->>'quantity')::integer,0)<1 THEN RAISE EXCEPTION 'Choose an active priced SKU and a positive quantity'; END IF;
    IF EXISTS(SELECT 1 FROM public.erp_quote_lines WHERE quote_id=p_id AND product_id=product.id)
      THEN RAISE EXCEPTION 'List each SKU only once'; END IF;
    INSERT INTO public.erp_quote_lines(quote_id,product_id,sku,product_name,quantity,unit_price,available_at_quote)
    VALUES(p_id,product.id,product.sku,product.name,(item->>'quantity')::integer,product.local_price,maison_workflow.available(product.id));
  END LOOP;
  PERFORM maison_workflow.log_event('QUOTATION_CREATED','erp_quotations',p_id);
  RETURN p_id;
END; $$;

CREATE FUNCTION maison_workflow.quote_decision(p_id uuid,p_action text,p_reviewed jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE q public.erp_quotations%ROWTYPE; item public.erp_quote_lines%ROWTYPE; items jsonb; new_order uuid; price numeric; available bigint;
BEGIN
  PERFORM maison_workflow.authorize('showroom_sales');
  SELECT * INTO STRICT q FROM public.erp_quotations WHERE id=p_id FOR UPDATE;
  IF q.status='converted' AND p_action='converted' THEN RETURN q.order_id; END IF;
  IF q.valid_until < (now() AT TIME ZONE 'Africa/Addis_Ababa')::date THEN RAISE EXCEPTION 'Quotation has expired'; END IF;
  IF NOT coalesce((q.status='draft' AND p_action='sent') OR (q.status='sent' AND p_action IN ('accepted','rejected'))
    OR (q.status='accepted' AND p_action='converted'),false) THEN RAISE EXCEPTION 'Quotation decision is no longer available'; END IF;
  IF p_action='converted' THEN
    FOR item IN SELECT * FROM public.erp_quote_lines WHERE quote_id=p_id ORDER BY product_id LOOP
      SELECT local_price INTO price FROM public.products WHERE id=item.product_id AND is_active FOR SHARE;
      IF price IS DISTINCT FROM item.unit_price THEN RAISE EXCEPTION 'Product activity or approved price changed. Issue a revised quotation.'; END IF;
      PERFORM 1 FROM public.stock_balances WHERE product_id=item.product_id ORDER BY location_id FOR SHARE;
      available := maison_workflow.available(item.product_id);
      IF available<item.quantity THEN RAISE EXCEPTION 'Available stock has changed. Review this quotation before conversion.'; END IF;
      IF p_reviewed->item.product_id::text IS DISTINCT FROM to_jsonb(available) THEN RAISE EXCEPTION 'Availability changed since review. Refresh Data and review the current units before converting'; END IF;
    END LOOP;
    SELECT jsonb_agg(jsonb_build_object('product_id',product_id,'quantity',quantity) ORDER BY product_id)
      INTO items FROM public.erp_quote_lines WHERE quote_id=p_id;
    new_order := public.erp_create_order(q.customer_name,q.phone,q.showroom_id,items,concat_ws(E'\n',nullif(q.notes,''),nullif(q.arrangements,'')));
  END IF;
  UPDATE public.erp_quotations SET status=p_action,order_id=new_order WHERE id=p_id;
  PERFORM maison_workflow.log_event('QUOTATION_'||upper(p_action),'erp_quotations',p_id,jsonb_build_object('reference',q.reference));
  RETURN coalesce(new_order,p_id);
END; $$;

CREATE FUNCTION public.erp_quote_decide(p_id uuid,p_action text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF p_action='converted' THEN RAISE EXCEPTION 'Review current stock before converting a quotation'; END IF;
  RETURN maison_workflow.quote_decision(p_id,p_action,NULL);
END; $$;
CREATE FUNCTION public.erp_convert_quotation(p_id uuid,p_reviewed jsonb) RETURNS uuid
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
  SELECT maison_workflow.quote_decision(p_id,'converted',p_reviewed);
$$;
CREATE FUNCTION public.erp_transfer_request(p_id uuid,p_reference text,p_product uuid,p_source uuid,p_destination uuid,
  p_quantity integer,p_reason text,p_responsible text,p_notes text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM maison_workflow.authorize('stock_clerk');
  PERFORM pg_advisory_xact_lock(hashtextextended('transfer:'||p_id,0));
  IF EXISTS(SELECT 1 FROM public.erp_transfer_requests WHERE id=p_id) THEN
    IF EXISTS(SELECT 1 FROM public.erp_transfer_requests WHERE id=p_id AND
      (reference,product_id,source_id,destination_id,requested,reason,responsible,notes)
      IS NOT DISTINCT FROM (trim(p_reference),p_product,p_source,p_destination,p_quantity,trim(p_reason),trim(p_responsible),trim(p_notes))) THEN RETURN p_id; END IF;
    RAISE EXCEPTION 'This request reference already saved different transfer details';
  END IF;
  IF nullif(trim(p_reference),'') IS NULL OR nullif(trim(p_reason),'') IS NULL OR coalesce(p_quantity,0)<1
    OR (SELECT count(*) FROM public.locations WHERE id IN(p_source,p_destination) AND is_active)<>2
    THEN RAISE EXCEPTION 'Choose distinct active areas, quantity, reason and request reference'; END IF;
  INSERT INTO public.erp_transfer_requests(id,reference,product_id,source_id,destination_id,requested,reason,responsible,notes)
  VALUES(p_id,trim(p_reference),p_product,p_source,p_destination,p_quantity,trim(p_reason),trim(p_responsible),trim(p_notes));
  RETURN p_id;
END; $$;
CREATE FUNCTION public.erp_transfer_decide(p_id uuid,p_decision text,p_quantity integer,p_note text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r public.erp_transfer_requests%ROWTYPE; issued uuid;
BEGIN
  PERFORM maison_workflow.authorize('stock_clerk');
  SELECT * INTO STRICT r FROM public.erp_transfer_requests WHERE id=p_id FOR UPDATE;
  IF p_decision='issue' AND r.decision='approved' THEN
    IF r.transfer_id IS NOT NULL THEN RETURN r.transfer_id; END IF;
    issued := public.erp_send_room_transfer(r.product_id,r.source_id,r.destination_id,r.approved,r.reference,r.notes);
    UPDATE public.erp_transfer_requests SET transfer_id=issued WHERE id=p_id;
    RETURN issued;
  END IF;
  IF r.decision <> 'pending' OR NOT coalesce(p_decision IN ('approved','rejected','cancelled'),false)
    THEN RAISE EXCEPTION 'This request already has a decision'; END IF;
  IF p_decision='approved' AND (coalesce(p_quantity,0)<1 OR p_quantity>r.requested)
    THEN RAISE EXCEPTION 'Approved quantity must be within the requested quantity'; END IF;
  IF p_decision<>'approved' AND nullif(trim(p_note),'') IS NULL THEN RAISE EXCEPTION 'Enter the reason for this decision'; END IF;
  UPDATE public.erp_transfer_requests SET decision=p_decision,approved=CASE WHEN p_decision='approved' THEN p_quantity END,
    decided_at=now(),decision_note=trim(p_note),test_decision=erp_testing.is_enabled() WHERE id=p_id;
  PERFORM maison_workflow.log_event('TRANSFER_'||upper(p_decision),'erp_transfer_requests',p_id,jsonb_build_object('reason',p_note));
  RETURN p_id;
END; $$;
CREATE FUNCTION public.erp_pick_batch(p_id uuid,p_line uuid,p_source uuid,p_quantity integer,p_address text,p_recipient text,p_phone text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE line public.sales_order_lines%ROWTYPE; ord public.sales_orders%ROWTYPE; held public.reservations%ROWTYPE;
  released integer; preparing integer; available integer;
BEGIN
  PERFORM maison_workflow.authorize('stock_clerk');
  SELECT * INTO STRICT line FROM public.sales_order_lines WHERE id=p_line;
  SELECT * INTO STRICT ord FROM public.sales_orders WHERE id=line.order_id FOR UPDATE;
  IF EXISTS(SELECT 1 FROM public.erp_preparations WHERE id=p_id) THEN
    IF EXISTS(SELECT 1 FROM public.erp_preparations WHERE id=p_id AND (line_id,source_id,quantity,address,recipient,phone)
      IS NOT DISTINCT FROM (p_line,p_source,p_quantity,trim(p_address),trim(p_recipient),trim(p_phone))) THEN RETURN p_id; END IF;
    RAISE EXCEPTION 'This pick request already saved a different batch';
  END IF;
  IF ord.status IN ('cancelled','refunded','delivered') OR ord.balance_due IS DISTINCT FROM 0 OR ord.paid_amount<>ord.total_amount
    THEN RAISE EXCEPTION 'Finance must clear the entire order before picking'; END IF;
  IF coalesce(p_quantity,0)<1 OR nullif(trim(p_address),'') IS NULL OR nullif(trim(p_recipient),'') IS NULL
    OR nullif(trim(p_phone),'') IS NULL THEN RAISE EXCEPTION 'Enter a quantity, destination, recipient and phone'; END IF;
  SELECT coalesce(sum(quantity),0) INTO released FROM public.deliveries WHERE line_id=p_line AND delivery_status<>'returned_for_review';
  SELECT coalesce(sum(quantity),0) INTO preparing FROM public.erp_preparations WHERE line_id=p_line AND stage NOT IN ('void','dispatched');
  IF p_quantity>line.quantity-released-preparing THEN RAISE EXCEPTION 'Quantity exceeds the remaining unprepared order line'; END IF;
  SELECT * INTO held FROM public.reservations WHERE order_id=ord.id AND product_id=line.product_id AND status='active';
  IF held.id IS NOT NULL AND (held.location_id<>p_source OR held.expires_at<=now() OR held.quantity<p_quantity)
    THEN RAISE EXCEPTION 'Review the reserved area, quantity and expiry before picking'; END IF;
  SELECT b.sellable_on_hand-b.active_reserved+coalesce(held.quantity,0) INTO available FROM public.stock_balances b
    JOIN public.locations l ON l.id=b.location_id WHERE b.product_id=line.product_id AND b.location_id=p_source AND l.is_active;
  IF coalesce(available,0)<p_quantity THEN RAISE EXCEPTION 'Insufficient available stock at the pick source'; END IF;
  INSERT INTO public.erp_preparations(id,order_id,line_id,source_id,quantity,address,recipient,phone,stage)
  VALUES(p_id,ord.id,p_line,p_source,p_quantity,trim(p_address),trim(p_recipient),trim(p_phone),'picking');
  PERFORM maison_workflow.log_event('PICKING_STARTED','erp_preparations',p_id,jsonb_build_object('quantity',p_quantity));
  RETURN p_id;
END; $$;

CREATE FUNCTION public.erp_prepare_batch(p_id uuid,p_action text,p_details jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE b public.erp_preparations%ROWTYPE; state text; notes text := trim(p_details->>'notes'); delivery uuid;
BEGIN
  PERFORM maison_workflow.authorize('stock_clerk');
  -- Same lock order as dispatch and the compatibility trigger.
  PERFORM 1 FROM public.sales_orders o JOIN public.erp_preparations p ON p.order_id=o.id WHERE p.id=p_id FOR UPDATE OF o;
  SELECT * INTO STRICT b FROM public.erp_preparations WHERE id=p_id FOR UPDATE;
  IF b.stage='dispatched' AND (p_action='dispatch' OR (p_action='pickup' AND b.pickup_reference=trim(p_details->>'reference'))) THEN RETURN b.delivery_id; END IF;
  IF p_action='void' AND b.stage NOT IN ('void','dispatched','picked_up') AND nullif(notes,'') IS NOT NULL THEN
    state := 'void';
  ELSIF EXISTS(SELECT 1 FROM public.sales_orders WHERE id=b.order_id AND (status IN ('delivered','cancelled','refunded') OR balance_due<>0))
    THEN RAISE EXCEPTION 'Review this closed or unpaid order before continuing preparation';
  ELSIF p_action='inspect' AND b.stage IN ('picking','inspection_failed') THEN
    IF p_details @> '{"product":true,"quantity":true,"condition":true,"packaging":true}' THEN state := 'inspected';
    ELSIF nullif(notes,'') IS NOT NULL THEN state := 'inspection_failed';
    ELSE RAISE EXCEPTION 'Explain the failed inspection so the batch can be reviewed'; END IF;
    UPDATE public.erp_preparations SET inspection_notes=notes WHERE id=p_id;
  ELSIF p_action='pack' AND b.stage='inspected' THEN
    IF (p_details->>'quantity')::integer IS DISTINCT FROM b.quantity THEN RAISE EXCEPTION 'Packed quantity must match this inspected batch'; END IF;
    UPDATE public.erp_preparations SET packed_at=now(),packed_quantity=b.quantity,packing_notes=notes,packing_reference=trim(p_details->>'reference') WHERE id=p_id;
    state := 'ready';
  ELSIF p_action='assign' AND b.stage='ready' THEN
    IF nullif(trim(p_details->>'driver'),'') IS NULL OR nullif(trim(p_details->>'phone'),'') IS NULL OR nullif(p_details->>'date','') IS NULL
      THEN RAISE EXCEPTION 'Enter driver name, contact number and assigned date'; END IF;
    UPDATE public.erp_preparations SET driver=trim(p_details->>'driver'),driver_phone=trim(p_details->>'phone'),vehicle=trim(p_details->>'vehicle'),
      planned_date=(p_details->>'date')::date,delivery_notes=notes WHERE id=p_id;
    state := 'assigned';
  ELSIF p_action='pickup' AND b.stage='assigned' THEN
    IF nullif(trim(p_details->>'reference'),'') IS NULL OR NOT coalesce(p_details @> '{"acknowledged":true}',false) THEN
      RAISE EXCEPTION 'Confirm warehouse handover and enter the pickup document reference'; END IF;
    -- A physical pickup is acknowledged only if stock can be released in this
    -- same transaction. Both events have their own immutable audit record.
    UPDATE public.erp_preparations SET pickup_at=now(),pickup_reference=trim(p_details->>'reference'),stage='releasing' WHERE id=p_id;
    PERFORM maison_workflow.log_event('PREPARATION_PICKED_UP','erp_preparations',p_id,
      jsonb_build_object('driver',b.driver,'reference',trim(p_details->>'reference'),'quantity',b.quantity));
    IF EXISTS(SELECT 1 FROM public.deliveries WHERE request_key=b.id) THEN RAISE EXCEPTION 'This batch reference already belongs to a dispatch. Review its movement history'; END IF;
    delivery := public.erp_dispatch_with_transport(b.line_id,b.quantity,b.source_id,b.address,b.recipient,b.phone,b.id,b.driver,b.planned_date);
    UPDATE public.erp_preparations SET delivery_id=delivery WHERE id=p_id;
    state := 'dispatched';
  ELSE RAISE EXCEPTION 'This action is unavailable at the current preparation stage'; END IF;
  UPDATE public.erp_preparations SET stage=state WHERE id=p_id;
  PERFORM maison_workflow.log_event('PREPARATION_'||upper(state),'erp_preparations',p_id,p_details || jsonb_build_object('quantity',b.quantity));
  RETURN coalesce(delivery,p_id);
END; $$;

-- A delivery insert from any caller must match an acknowledged batch on a
-- managed order. The order lock serializes opt-in with ordinary dispatch.
CREATE FUNCTION maison_workflow.check_dispatch() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM 1 FROM public.sales_orders WHERE id=NEW.order_id FOR UPDATE;
  IF EXISTS(SELECT 1 FROM public.erp_preparations WHERE order_id=NEW.order_id) THEN
    IF NOT EXISTS(SELECT 1 FROM public.erp_preparations p JOIN public.locations l ON l.id=p.source_id AND l.is_active
      WHERE p.id=NEW.request_key AND p.stage='releasing' AND p.line_id=NEW.line_id AND p.order_id=NEW.order_id
      AND p.source_id=NEW.source_location_id AND p.quantity=NEW.quantity AND p.address=NEW.delivery_address
      AND p.recipient=NEW.recipient_name AND p.phone=NEW.recipient_phone) THEN
      RAISE EXCEPTION 'Complete inspection, packing and driver pickup for this batch before dispatch';
    END IF;
  END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER erp_prepared_dispatch BEFORE INSERT ON public.deliveries FOR EACH ROW EXECUTE FUNCTION maison_workflow.check_dispatch();

-- For a prepared shipment, the signed scan and handover commit together.
-- Legacy handovers retain their existing signed-reference procedure.
CREATE FUNCTION public.erp_sign_prepared(p_delivery uuid,p_recipient text,p_reference text,p_path text,p_filename text,p_mime text,p_remarks text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM maison_workflow.authorize('stock_clerk');
  IF nullif(trim(p_filename),'') IS NULL OR NOT coalesce(p_mime IN ('application/pdf','image/jpeg','image/png','image/webp'),false)
    OR NOT coalesce(p_path LIKE ('handover/'||erp_testing.actor()::text||'/'||p_delivery::text||'/%'),false) THEN
    RAISE EXCEPTION 'Choose the signed document uploaded for this dispatch'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.erp_preparations WHERE delivery_id=p_delivery) THEN RAISE EXCEPTION 'Choose a dispatched preparation batch'; END IF;
  PERFORM 1 FROM public.sales_orders o JOIN public.deliveries d ON d.order_id=o.id WHERE d.id=p_delivery FOR UPDATE OF o;
  IF EXISTS(SELECT 1 FROM public.deliveries d JOIN public.erp_evidence e ON e.delivery_id=d.id
    WHERE d.id=p_delivery AND d.delivery_status='delivered' AND d.signed_by=trim(p_recipient)
      AND d.signed_reference=trim(p_reference) AND e.storage_path=p_path) THEN RETURN; END IF;
  PERFORM public.erp_confirm_delivery(p_delivery,p_recipient,p_reference);
  PERFORM public.erp_attach_evidence(NULL,p_delivery,p_path,p_filename,p_mime);
  PERFORM maison_workflow.log_event('HANDOVER_DOCUMENT_RECORDED','deliveries',p_delivery,jsonb_build_object('notes',p_remarks,'reference',p_reference));
END; $$;
CREATE FUNCTION maison_workflow.check_signature() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.delivery_status='delivered' AND EXISTS(SELECT 1 FROM public.erp_preparations WHERE id=NEW.request_key)
    AND NOT EXISTS(SELECT 1 FROM public.erp_evidence WHERE delivery_id=NEW.id) THEN
    RAISE EXCEPTION 'Attach the signed customer handover before completing this prepared delivery'; END IF;
  RETURN NULL;
END; $$;
CREATE CONSTRAINT TRIGGER erp_prepared_signature AFTER UPDATE OF delivery_status ON public.deliveries
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION maison_workflow.check_signature();

-- No implicit exposure through Supabase's existing default privileges.
DO $$
DECLARE t text; f regprocedure;
BEGIN
  FOREACH t IN ARRAY ARRAY['erp_quotations','erp_quote_lines','erp_transfer_requests','erp_preparations'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated',t);
  END LOOP;
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname IN
    ('erp_quote_create','erp_quote_decide','erp_convert_quotation','erp_transfer_request','erp_transfer_decide','erp_pick_batch','erp_prepare_batch','erp_sign_prepared')
  LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated',f); END LOOP;
END; $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA maison_workflow FROM PUBLIC, anon, authenticated;

-- Operators may flag a database-rejected action for review in a separate
-- transaction. A lost network response is an unknown outcome, not a rejection.
CREATE TABLE public.erp_workflow_issues (
  id uuid PRIMARY KEY, area text NOT NULL, reference text NOT NULL, message text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), recorded_by uuid NOT NULL REFERENCES public.staff_profiles,
  resolved_at timestamptz, resolution text, resolved_by uuid REFERENCES public.staff_profiles
);
ALTER TABLE public.erp_workflow_issues ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.erp_workflow_issues FROM PUBLIC, anon, authenticated;
CREATE FUNCTION public.erp_flag_issue(p_id uuid,p_area text,p_reference text,p_message text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF erp_testing.actor() IS NULL OR erp_testing.workflow_role('admin') IS NULL THEN RAISE EXCEPTION 'A workflow operator is required'; END IF;
  IF nullif(trim(p_reference),'') IS NULL OR nullif(trim(p_message),'') IS NULL OR nullif(trim(p_area),'') IS NULL
    THEN RAISE EXCEPTION 'Enter the affected reference and recorded error'; END IF;
  INSERT INTO public.erp_workflow_issues(id,area,reference,message,recorded_by)
  VALUES(p_id,trim(p_area),trim(p_reference),trim(p_message),erp_testing.actor()) ON CONFLICT(id) DO NOTHING;
  RETURN p_id;
END $$;
CREATE FUNCTION public.erp_resolve_issue(p_id uuid,p_resolution text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM maison_workflow.authorize('admin');
  IF nullif(trim(p_resolution),'') IS NULL THEN RAISE EXCEPTION 'Record how the rejection was resolved'; END IF;
  UPDATE public.erp_workflow_issues SET resolved_at=now(),resolution=trim(p_resolution),resolved_by=erp_testing.actor()
    WHERE id=p_id AND resolved_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'This review case is already closed or missing'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.erp_flag_issue(uuid,text,text,text), public.erp_resolve_issue(uuid,text) FROM PUBLIC,anon,authenticated;

-- Serialize simultaneous signed handovers before the original RPC calculates
-- the sum of signed quantities for the whole order.
CREATE FUNCTION maison_workflow.lock_handover_order() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM 1 FROM public.sales_orders WHERE id=NEW.order_id FOR UPDATE;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION maison_workflow.lock_handover_order() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER erp_serialize_handover BEFORE UPDATE OF delivery_status ON public.deliveries
FOR EACH ROW WHEN (NEW.delivery_status='delivered' AND OLD.delivery_status IS DISTINCT FROM 'delivered')
EXECUTE FUNCTION maison_workflow.lock_handover_order();
