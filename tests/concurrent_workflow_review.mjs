// Standalone integration test. Requires the isolated local review fixture.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
const client = createClient('http://127.0.0.1:56421', process.env.MAISON_REVIEW_PUBLISHABLE_KEY, {
  auth: { persistSession: false },
});
async function rpc(name, args) {
  const result = await client.rpc(name, args);
  assert.ifError(result.error && Error(result.error.message));
  return result.data;
}
async function rows(table, column, id) {
  const r = await client.from(table).select('*').eq(column, id);
  assert.ifError(r.error && Error(r.error.message));
  return r.data;
}
const access = await client.from('erp_quotations').select('id').limit(1);
assert.equal(access.error, null, 'Local review fixture is required');
const code = 'RACE-' + randomUUID().slice(0, 8);
const [wh] = await rows('locations', 'code', 'WH');
const [sr] = await rows('locations', 'code', 'SR-1');
const p = await rpc('erp_create_draft_product', {
  p_sku: code,
  p_name: 'Concurrent test chair',
  p_category: 'Chair',
  p_description: '',
});
await rpc('erp_review_product', {
  p_product_id: p,
  p_name: 'Concurrent test chair',
  p_description: '',
  p_category: 'Chair',
  p_local_price: 100,
  p_is_active: true,
  p_reason: 'Disposable test',
});
await rpc('erp_receive_warehouse', {
  p_product: p,
  p_quantity: 5,
  p_supplier: 'Test supplier',
  p_reference: code,
  p_notes: '',
  p_document_path: '',
  p_document_name: '',
});
const requests = await Promise.all(
  [1, 2].map((i) =>
    rpc('erp_transfer_request', {
      p_id: randomUUID(),
      p_reference: code + i,
      p_product: p,
      p_source: wh.id,
      p_destination: sr.id,
      p_quantity: 4,
      p_reason: 'Test',
      p_notes: '',
      p_responsible: '',
    }),
  ),
);
const decide = (id, decision) => ({ p_id: id, p_quantity: 4, p_decision: decision, p_note: '' });
await Promise.all(requests.map((id) => rpc('erp_transfer_decide', decide(id, 'approved'))));
const attempts = await Promise.all(
  requests.map((id) => client.rpc('erp_transfer_decide', decide(id, 'issue'))),
);
assert.equal(attempts.filter((r) => !r.error).length, 1);
assert.match(attempts.find((r) => r.error).error.message, /Insufficient/);
const transfer = attempts.find((r) => !r.error).data;
const arrivals = await Promise.all(
  [1, 2].map(() =>
    client.rpc('erp_receive_room_transfer', { p_transfer: transfer, p_quantity: 4, p_discrepancy: '' }),
  ),
);
assert.equal(arrivals.filter((r) => !r.error).length, 1);
assert.equal(
  (await rows('stock_balances', 'product_id', p)).reduce((s, b) => s + b.sellable_on_hand, 0),
  5,
);
const q = await rpc('erp_quote_create', {
  p_id: randomUUID(),
  p_customer: 'Race ' + code,
  p_phone: '000',
  p_showroom: sr.id,
  p_valid_until: '2099-01-01',
  p_notes: '',
  p_arrangements: '',
  p_items: [{ product_id: p, quantity: 2 }],
});
for (const action of ['sent', 'accepted']) await rpc('erp_quote_decide', { p_id: q, p_action: action });
const [order, again] = await Promise.all(
  [1, 2].map(() => rpc('erp_convert_quotation', { p_id: q, p_reviewed: { [p]: 5 } })),
);
assert.equal(order, again);
await rpc('erp_record_payment', { p_order_id: order, p_amount: 200, p_method: 'cash', p_reference: code });
const [line] = await rows('sales_order_lines', 'order_id', order);
const b = await rpc('erp_pick_batch', {
  p_id: randomUUID(),
  p_line: line.id,
  p_source: sr.id,
  p_quantity: 1,
  p_recipient: 'Test',
  p_address: 'Test',
  p_phone: '000',
});
const batch = (action, details) =>
  rpc('erp_prepare_batch', { p_id: b, p_action: action, p_details: details });
await batch('inspect', { product: true, condition: true, quantity: true, packaging: true });
await batch('pack', { quantity: 1 });
await batch('assign', { driver: 'Driver', phone: '000', date: '2099-01-01' });
const [d, retry] = await Promise.all(
  [1, 2].map(() => batch('pickup', { acknowledged: true, reference: 'PICK-' + code })),
);
assert.equal(d, retry);
assert.equal((await rows('deliveries', 'order_id', order)).length, 1);
assert.equal(
  (await rows('stock_balances', 'product_id', p)).find((b) => b.location_id === sr.id).sellable_on_hand,
  3,
);
console.log(
  'Pass: competing transfer issues, concurrent receipt, concurrent quote conversion and simultaneous pickup retries produce one physical posting.',
);
const legacy = await rpc('erp_create_order', {
  p_customer_name: 'Concurrent signatures',
  p_customer_phone: '000',
  p_showroom_id: sr.id,
  p_items: [{ product_id: p, quantity: 2 }],
  p_notes: 'Legacy direct release',
});
await rpc('erp_record_payment', {
  p_order_id: legacy,
  p_amount: 200,
  p_method: 'cash',
  p_reference: 'SIGN-' + code,
});
const [legacyLine] = await rows('sales_order_lines', 'order_id', legacy);
const shipments = await Promise.all(
  [1, 2].map(() =>
    rpc('erp_dispatch_line', {
      p_line_id: legacyLine.id,
      p_quantity: 1,
      p_location_id: sr.id,
      p_address: 'Test',
      p_recipient: 'Test',
      p_phone: '000',
      p_request_key: randomUUID(),
    }),
  ),
);
await Promise.all(
  shipments.map((d, i) =>
    rpc('erp_confirm_delivery', { p_delivery_id: d, p_signed_by: 'Reviewer', p_signed_reference: code + i }),
  ),
);
assert.equal((await rows('sales_orders', 'id', legacy))[0].status, 'delivered');
console.log('Pass: simultaneous final signed handovers close the legacy order.');
