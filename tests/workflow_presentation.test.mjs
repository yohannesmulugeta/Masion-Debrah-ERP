import test from 'node:test';
import assert from 'node:assert/strict';
import {
  etDay,
  etTime,
  financeSummary,
  originalHold,
  quoteStatus,
  reservationLabel,
} from '../src/live/workflowPresentation.ts';

test('quotation validity includes the last Ethiopia calendar day', () => {
  const now = new Date('2026-11-20T21:05:00Z');
  assert.equal(etDay(now), '2026-11-21');
  assert.match(etTime(now.toISOString()), /00:05 EAT/);
  assert.equal(quoteStatus({ status: 'accepted', valid_until: '2026-11-20' }, etDay(now)), 'expired');
  assert.equal(quoteStatus({ status: 'converted', valid_until: '2026-11-20' }, etDay(now)), 'converted');
});
test('finance uses posted cents, preserves refunds and flags historical ledger gaps', () => {
  const order = { status: 'paid', total_amount: 0.3, paid_amount: 0.3 };
  assert.deepEqual(financeSummary(order, [{ amount: 0.1 }, { amount: 0.2 }], []), {
    gross: 0.3,
    refunded: 0,
    net: 0.3,
    due: 0,
    clearance: 'Fully paid',
  });
  assert.equal(
    financeSummary({ ...order, status: 'cancelled' }, [{ amount: 0.3 }], [{ amount: 0.3 }]).net,
    0,
  );
  assert.equal(financeSummary(order, [], []).clearance, 'Review payment ledger');
});
test('expired active stock waits for review, fulfilled stock has a final outcome', () => {
  const hold = { status: 'active', review_at: '2026-11-19T00:00Z', expires_at: '2026-11-21T00:00Z' };
  assert.equal(reservationLabel(hold, Date.parse('2026-11-20T00:00Z')), 'Review due');
  assert.match(reservationLabel(hold, Date.parse('2026-11-21T00:00Z')), /Expired/);
  assert.equal(reservationLabel({ ...hold, status: 'fulfilled' }), 'Fulfilled');
});
test('original held units require creation evidence, including for partly consumed reservations', () => {
  const r = { id: 'h', quantity: 1, product_id: 'p', location_id: 'l', created_at: 't' };
  const m = {
    movement_type: 'reservation_hold',
    reference_no: 'SO',
    product_id: 'p',
    source_location_id: 'l',
    created_at: 't',
    quantity: 4,
  };
  assert.equal(originalHold(r, 'SO', [], []), null);
  assert.equal(originalHold(r, 'SO', [], [m]), 4);
  assert.equal(originalHold(r, 'SO', [], [m, m]), null);
  assert.equal(
    originalHold(
      r,
      'SO',
      [{ entity_id: 'h', action: 'RESERVATION_CREATED', new_values: { quantity: 5 } }],
      [],
    ),
    5,
  );
});
test('an ambiguous dispatch keeps its request key after refresh and clears it after confirmation', async () => {
  const { dispatchRetry } = await import('../src/live/dispatchRetry.ts');
  const entries = new Map();
  const storage = {
    getItem: (k) => entries.get(k) ?? null,
    setItem: (k, v) => entries.set(k, v),
    removeItem: (k) => entries.delete(k),
  };
  const data = { line: 'example', quantity: 1, recipient: 'Private customer' };
  const first = await dispatchRetry('isolated', data, storage);
  assert.equal((await dispatchRetry('isolated', data, storage)).key, first.key);
  assert.ok(!JSON.stringify([...entries]).includes(data.recipient));
  first.complete();
  assert.notEqual((await dispatchRetry('isolated', data, storage)).key, first.key);
});
