// Run against the disposable Vite + Supabase review instance only.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const url = 'http://127.0.0.1:56430';
const api = process.env.MAISON_REVIEW_API || 'http://127.0.0.1:56421';
assert.ok(['http://127.0.0.1:54321', 'http://127.0.0.1:56421'].includes(api), 'Use an isolated loopback review database');
const suffix = Date.now().toString(36);
const customer = 'Review customer ' + suffix;
const browser = await chromium.launch({ channel: process.env.MAISON_BROWSER_CHANNEL || 'chrome' });
const page = await browser.newPage();
page.setDefaultTimeout(12000);
const errors = [];
const failures = [];

page.on('console', (m) => {
  if (m.type() === 'error') failures.push(m.text().replace(/https?:\/\/[^\s]+/g, '[URL]'));
});
page.on('requestfailed', (r) => failures.push([new URL(r.url()).pathname, r.failure()?.errorText]));
page.on('response', (r) => {
  if (r.status() >= 400) failures.push([new URL(r.url()).pathname, r.status()]);
});
page.on('pageerror', (e) => errors.push(e.message));
await page.route(
  (requestUrl) => ![url, api].includes(requestUrl.origin),
  (r) => r.abort(),
);
const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const nav = async (name) => {
  await page.getByText(/ISOLATED WORKFLOW REVIEW/).waitFor();
  if (await page.getByRole('button', { name: 'Open navigation' }).isVisible())
    await button(page, 'Open navigation').click();
  await page
    .getByRole('navigation')
    .getByRole('button', { name: new RegExp(name) })
    .click();
};
const section = (heading) =>
  page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: heading, exact: true }) })
    .last();
const success = async (message) => page.locator('.live-success').filter({ hasText: message }).waitFor();
try {
  await page.goto(url + '/#sales');
  await page.getByText(/ISOLATED WORKFLOW REVIEW/).waitFor();
  const fixture = await page.evaluate(
    async ({ suffix, api }) => {
      const { supabase: db } = await import('/src/lib/supabase.ts');
      if (db.supabaseUrl.replace(/\/$/, '') !== api) throw Error('Unexpected database URL');
      async function rpc(name, args) {
        const r = await db.rpc(name, args);
        if (r.error) throw Error(r.error.message);
        return r.data;
      }
      const sku = 'BROWSER-' + suffix;
      const p = await rpc('erp_create_draft_product', {
        p_sku: sku,
        p_name: 'Review chair',
        p_category: 'Chair',
        p_description: '',
      });
      await rpc('erp_review_product', {
        p_product_id: p,
        p_name: 'Review chair',
        p_category: 'Chair',
        p_description: '',
        p_local_price: 125.25,
        p_is_active: true,
        p_reason: 'Isolated browser test',
      });
      await rpc('erp_receive_warehouse', {
        p_product: p,
        p_quantity: 8,
        p_reference: sku,
        p_supplier: 'Test supplier',
        p_notes: '',
        p_document_path: '',
        p_document_name: '',
      });
      const { data } = await db.from('locations').select('id,code');
      return { p, sku, wh: data.find((r) => r.code === 'WH').id, sr: data.find((r) => r.code === 'SR-1').id };
    },
    { suffix, api },
  );

  await page.reload();
  await page.getByRole('heading', { name: 'Sales', exact: true }).waitFor();
  assert.equal(await page.locator('nav .nav-item').count(), 6);
  await button(page, 'Quotations').click();
  await button(page, 'New quotation').click();
  const form = section('Create quotation').locator('form');
  await form.getByLabel('Customer name').fill(customer);
  await form.getByLabel('Customer phone').fill('000');
  await form.getByLabel('Showroom', { exact: true }).selectOption(fixture.sr);
  await form.getByLabel(/Valid through/).fill('2099-12-31');
  await form.getByLabel('Delivery or collection arrangements').fill('Test delivery');
  await form.getByRole('combobox', { name: /^Product/ }).selectOption(fixture.p);
  await form.getByLabel('Quantity', { exact: true }).fill('2');
  await button(form, 'Save draft quotation').click();
  const quoteRow = page.locator('.live-order-record').filter({ hasText: customer });
  await button(quoteRow, 'View quotation').click();
  await button(page, 'Mark sent').click();
  await button(page, 'Record acceptance').click();
  await page.route(
    '**/rpc/erp_convert_quotation',
    async (route) => {
      await route.fetch();
      await route.abort('failed');
    },
    { times: 1 },
  );
  await button(page, 'Convert to order').click();
  await page.getByRole('alert').waitFor();
  await button(page, 'Convert to order').click();
  await button(page, 'Open linked sales order').click();
  const order = await page.locator('#selected-order-title').innerText();
  assert.equal(await page.getByText('Order timeline', { exact: true }).count(), 0);
  await button(page, 'Record payment').click();
  assert.equal(await page.getByLabel('Order', { exact: true }).count(), 0);
  await page.getByLabel('Amount in ETB').fill('50');
  await page.getByLabel('Payment method').selectOption('cash');
  await page.getByLabel('Verified payment reference').fill('DEPOSIT-' + suffix);
  await button(page, 'Record payment').click();
  await success('Payment recorded');
  await button(page, 'Back to order').click();
  await button(page, 'Reservation').click();
  await button(page, 'Reserve stock').click();
  await page.getByLabel('Stock area').selectOption(fixture.wh);
  await page.getByLabel('Quantity', { exact: true }).fill('2');
  await button(page, 'Reserve stock').click();
  await success('Stock reserved');
  await button(page, 'Back to order').click();
  await button(page, 'Payments').click();
  await button(page, 'Record payment').click();
  await page.getByLabel('Amount in ETB').fill('200.50');
  await page.getByLabel('Payment method').selectOption('bank_transfer');
  await page.getByLabel('Verified payment reference').fill('FINAL-' + suffix);
  await button(page, 'Record payment').click();
  await success('Payment recorded');
  await button(page, 'Back to order').click();
  for (let i = 1; i <= 2; i++) {
    await button(page, 'Prepare order').click();
    await page.getByRole('heading', { name: 'Prepare order', exact: true }).waitFor();
    await page.getByLabel('Quantity to prepare').fill('1');
    await page.getByLabel('Source stock').selectOption(fixture.wh);
    await page.getByLabel('Requested destination').fill('Review destination');
    assert.equal(await page.getByLabel('Intended recipient').inputValue(), customer);
    assert.equal(await page.getByLabel('Recipient phone').inputValue(), '000');
    if (i === 1) {
      await page.getByLabel('Problem to review').fill('Packaging needs review');
      await button(page, 'Record preparation issue').click();
      await page.locator('details[id^="batch-"]').waitFor();
    }
    for (const label of [
      'Correct product and SKU',
      'Correct quantity',
      'Condition checked',
      'Packed and protected',
    ])
      await page.getByLabel(label, { exact: true }).check();
    await button(page, 'Ready for dispatch').click();
    await page.getByLabel('Driver or collector').fill('Test driver');
    await page.getByLabel('Contact number').fill('000');
    await page.getByLabel('Assigned delivery date').fill('2099-10-01');
    await button(page, 'Assign driver').click();
    await page.getByLabel(/Warehouse handed/).check();
    await page.getByLabel('Pickup document reference').fill('PICK-' + suffix + '-' + i);
    await button(page, 'Confirm pickup and dispatch').click();
    await success('dispatch posted');
    assert.equal(await page.getByLabel('Actual recipient').inputValue(), customer);
    await page.getByLabel('Signed handover reference').fill('SIGN-' + suffix + '-' + i);
    await page.getByLabel('Signed document', { exact: true }).setInputFiles({
      name: 'signed.png',
      mimeType: 'image/png',
      buffer: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jH0AAAAAASUVORK5CYII=',
        'base64',
      ),
    });
    await button(page, 'Complete signed handover').click();
    await success('Signed customer handover recorded');
    await button(page, 'Back to order').click();
    const state = await page.locator('.live-order-status').innerText();
    assert.equal(state.toLowerCase(), i === 1 ? 'partially dispatched' : 'delivered');
  }
  await button(page, 'History').click();
  await page.getByText('Delivery completed', { exact: true }).first().waitFor();
  assert.ok((await page.getByText('Driver pickup confirmed', { exact: true }).count()) === 2);
  const route = page.url();
  await page.reload();
  await page.getByText('Delivery completed', { exact: true }).waitFor();
  assert.equal(page.url(), route);
  await page.goBack();
  await page.getByRole('heading', { name: 'Order overview', exact: true }).waitFor();
  await nav('Warehouse');
  await button(page, 'Room transfers').click();
  await button(page, 'Request transfer').click();
  await page.getByLabel('SKU and product').selectOption(fixture.p);
  await page.getByLabel('From', { exact: true }).selectOption(fixture.wh);
  await page.getByLabel('To', { exact: true }).selectOption(fixture.sr);
  await page.getByLabel('Requested quantity').fill('3');
  const reference = 'MOVE-' + suffix;
  await page.getByLabel('Request reference').fill(reference);
  await page.getByLabel('Reason', { exact: true }).fill('Test showroom transfer');
  await button(page, 'Submit request').click();
  await button(page, 'Approve').click();
  await button(page, 'Issue approved stock').click();
  await button(page, 'Go to destination receipt').click();
  await page.getByLabel('Sellable units that arrived').fill('2');
  await page.getByLabel('Explain any shortage or damage').fill('One missing test unit');
  await button(page, 'Record arrival').click();
  await success('Arrival recorded');
  await nav('Reports');
  await button(page, 'Work queues').click();
  const discrepancy = page.getByRole('row')
    .filter({ hasText: 'Transfer discrepancies' })
    .filter({ hasText: reference });
  await discrepancy.getByRole('button', { name: /^Open / }).click();
  assert.match(await page.locator('main').innerText(), /One missing test unit/);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await page.getByRole('heading', { name: 'Receive transfer', exact: true }).waitFor();
  assert.ok(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    'Mobile page overflows',
  );
  await nav('Sales');
  await page.getByLabel('Show', { exact: true }).selectOption('all');
  await page.getByLabel('Find order').fill(order);
  await button(page.locator('tr').filter({ hasText: order }), 'View order').click();
  if (process.env.MAISON_REVIEW_SCREENSHOT)
    await page.screenshot({ path: process.env.MAISON_REVIEW_SCREENSHOT, fullPage: true });
  assert.deepEqual(errors, []);
  console.log(
    'Pass: six main pages, quotation retry, linked order, deposit reservation, full payment, combined checklist failure/review, partial batches, pickup, signed files, history subpage, refresh/back, transfer shortage and mobile layout.',
  );
} catch (error) {
  console.error('Visible alerts:', await page.getByRole('alert').allTextContents());
  throw error;
} finally {
  await browser.close();
}
