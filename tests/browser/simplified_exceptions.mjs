// Run only against the isolated local review.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
const b = await chromium.launch({ channel: 'chrome' });
const p = await b.newPage();
p.setDefaultTimeout(12000);
const button = (name) => p.getByRole('button', { name, exact: true });
try {
  await p.goto('http://127.0.0.1:56430');
  await p.getByRole('heading', { name: 'Sales', exact: true }).waitFor();
  const fixture = await p.evaluate(async () => {
    const { supabase: db } = await import('/src/lib/supabase.ts');
    if (db.supabaseUrl !== 'http://127.0.0.1:56421') throw Error('Local review required');
    const run = crypto.randomUUID().slice(0, 8),
      name = 'Simple exception ' + run;
    async function rpc(n, args) {
      const r = await db.rpc(n, args);
      if (r.error) throw Error(r.error.message);
      return r.data;
    }
    const product = await rpc('erp_create_catalogue_draft', {
      p_sku: 'EX-' + run,
      p_name: 'Exception test chair',
      p_category: 'Chair',
      p_description: '',
      p_variant: '',
    });
    await rpc('erp_review_product', {
      p_product_id: product,
      p_name: 'Exception test chair',
      p_category: 'Chair',
      p_description: '',
      p_local_price: 100,
      p_is_active: true,
      p_reason: 'Disposable UI test',
    });
    await rpc('erp_receive_warehouse', {
      p_product: product,
      p_quantity: 3,
      p_reference: 'EX-' + run,
      p_supplier: 'Maison Debrah',
      p_notes: '',
      p_document_path: '',
      p_document_name: '',
    });
    const { data: areas } = await db.from('locations').select('id,code');
    return {
      product,
      name,
      run,
      wh: areas.find((l) => l.code === 'WH').id,
      sr: areas.find((l) => l.code === 'SR-1').id,
    };
  });
  await p.reload();
  await button('New order').click();
  await p.getByLabel('Customer name').fill(fixture.name);
  await p.getByLabel('Customer phone').fill('000');
  await p.getByLabel('Showroom', { exact: true }).selectOption(fixture.sr);
  await p.getByRole('combobox', { name: /^Product/ }).selectOption(fixture.product);
  await button('Confirm order').click();
  await p.locator('#selected-order-title').waitFor();
  const order = await p.locator('#selected-order-title').innerText();
  await button('Open finance').click();
  await p.getByLabel('Amount in ETB').fill('100');
  await p.getByLabel('Payment method').selectOption('cash');
  await p.getByLabel('Verified payment reference').fill('EX-PAY-' + fixture.run);
  await button('Record payment').click();
  await p.locator('.live-success').filter({ hasText: 'Payment recorded' }).waitFor();
  await button('Back to order').click();
  await button('Open deliveries').click();
  await p.getByLabel('Quantity to prepare').fill('1');
  await p.getByLabel('Source and unreserved stock').selectOption(fixture.wh);
  await p.getByLabel('Requested destination').fill('Test address');
  for (const label of [
    'Correct product and SKU',
    'Correct quantity',
    'Condition checked',
    'Packed and protected',
  ])
    await p.getByLabel(label, { exact: true }).check();
  await button('Ready for dispatch').click();
  await p.getByLabel('Driver or collector').fill('Test driver');
  await p.getByLabel('Contact number').fill('000');
  await p.getByLabel('Assigned delivery date').fill('2099-01-01');
  await button('Assign driver').click();
  await p.getByLabel(/Warehouse handed/).check();
  await p.getByLabel('Pickup document reference').fill('EX-PICK-' + fixture.run);
  await button('Confirm pickup and dispatch').click();
  await p.locator('.live-success').filter({ hasText: 'dispatch posted' }).waitFor();
  await button('Back to order').click();
  await button('Open deliveries').click();
  await button('Report problem').click();
  await p.getByLabel('Failure reason').fill('Customer unavailable for test');
  await button('Record failed delivery').click();
  await p.locator('.live-success').filter({ hasText: 'Delivery marked failed' }).waitFor();
  await button('Back to order').click();
  await button('Payments').click();
  assert.equal(await button('Refund and cancel').count(), 0);
  await button('Back to order').click();
  await button('Open deliveries').click();
  await button('Receive to quarantine').click();
  await p.locator('.live-success').filter({ hasText: 'quarantine' }).waitFor();
  await button('Back to order').click();
  await button('Payments').click();
  await button('Refund and cancel').click();
  await p.getByLabel('Reason agreed with customer').fill('Returned unsigned test item');
  await p.getByLabel('Refund transaction reference').fill('EX-REFUND-' + fixture.run);
  await button('Record full refund and cancel').click();
  await p.locator('.live-success').filter({ hasText: 'Refund and cancellation recorded' }).waitFor();
  await button('Back to order').click();
  assert.match((await p.locator('.live-order-status').innerText()).toLowerCase(), /cancelled/);
  const stock = await p.evaluate(async ({ product, wh }) => {
    const { supabase: db } = await import('/src/lib/supabase.ts');
    return (
      await db
        .from('stock_balances')
        .select('sellable_on_hand,quarantine_count')
        .eq('product_id', product)
        .eq('location_id', wh)
        .single()
    ).data;
  }, fixture);
  assert.deepEqual(stock, { sellable_on_hand: 2, quarantine_count: 1 });
  console.log(
    'Pass: direct sale, Finance payment, preparation, failed delivery, refund unavailable before return, quarantine receipt, full refund and retained quarantine stock. ' +
      order,
  );
} finally {
  await b.close();
}
