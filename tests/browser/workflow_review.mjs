// Run against the disposable Vite + Supabase review instance only.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const url = 'http://127.0.0.1:56430';
const api = 'http://127.0.0.1:56421';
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
  await page.goto(url);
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
  await nav('Showroom Orders');
  await button(page, 'Create quotation').click();
  const form = section('Create quotation').locator('form');
  await form.getByLabel('Customer name').fill(customer);
  await form.getByLabel('Customer phone').fill('000');
  await form.getByLabel('Showroom', { exact: true }).selectOption(fixture.sr);
  await form.getByLabel(/Valid through/).fill('2099-12-31');
  await form.getByLabel('Delivery or collection arrangements').fill('Test delivery');
  await form.getByRole('combobox', { name: /^Product/ }).selectOption(fixture.p);
  await form.getByLabel('Quantity', { exact: true }).fill('2');
  await button(form, 'Save draft quotation').click();
  await success('Draft quotation saved');
  const quote = section('Quotation register').locator('details').filter({ hasText: customer });
  await quote.locator('summary').click();
  await button(quote, 'Mark sent').click();
  await button(quote, 'Record acceptance').click();
  await page.route(
    '**/rpc/erp_convert_quotation',
    async (route) => {
      await route.fetch();
      await route.abort('failed');
    },
    { times: 1 },
  );
  await button(quote, 'Convert to order').click();
  await page.getByRole('alert').waitFor();
  await button(quote, 'Convert to order').click();
  await button(quote, 'Open linked sales order').click();
  const order = await page.locator('#selected-order-title').innerText();
  await nav('Payments & Balances');
  const finance = section('Record Finance-confirmed payment').locator('form');
  const option = await finance.locator('option').filter({ hasText: order }).getAttribute('value');
  await finance.getByLabel('Order with balance due').selectOption(option);
  await finance.getByLabel('Amount in ETB').fill('250.50');
  await finance.getByLabel('Payment method').selectOption('cash');
  await finance.getByLabel('Verified payment reference').fill('PAY-' + suffix);
  await button(finance, 'Record payment').click();
  await success('Payment recorded');
  const proof = section('Payment proof');
  const payId = await proof
    .locator('option')
    .filter({ hasText: 'PAY-' + suffix })
    .getAttribute('value');
  await proof.getByLabel('Recorded payment').selectOption(payId);
  const testPdf = process.env.MAISON_REVIEW_PDF === '1';
  const proofFile = {
    name: 'proof.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jH0AAAAAASUVORK5CYII=',
      'base64',
    ),
  };
  if (testPdf) {
    const receipt = await browser.newPage();
    await receipt.setContent('<h1>Isolated payment receipt</h1>');
    Object.assign(proofFile, { name: 'proof.pdf', mimeType: 'application/pdf', buffer: await receipt.pdf() });
    await receipt.close();
  }
  await proof.getByLabel('PDF or image, maximum 10 MB').setInputFiles(proofFile);
  await button(proof, 'Attach private file').click();
  await success('Payment proof attached');
  const proofVerified = await page.evaluate(
    async ({ id, testPdf }) => {
      const { supabase: db } = await import('/src/lib/supabase.ts');
      const { data: e } = await db.from('erp_evidence').select('storage_path').eq('payment_id', id).single();
      const { data: url } = await db.storage.from('erp-private-evidence').createSignedUrl(e.storage_path, 60);
      const bytes = new Uint8Array(await (await fetch(url.signedUrl)).arrayBuffer());
      return testPdf
        ? new TextDecoder().decode(bytes.slice(0, 5)) === '%PDF-'
        : bytes[0] === 137 && bytes[1] === 80;
    },
    { id: payId, testPdf },
  );
  assert.equal(proofVerified, true);
  await nav('Deliveries & Handover');
  const prep = section('Picking and dispatch preparation');
  await prep.getByText('Start a pick list', { exact: true }).click();
  const pick = prep.locator('form').first();
  await pick
    .getByLabel('Fully paid order item')
    .selectOption(await pick.locator('option').filter({ hasText: order }).getAttribute('value'));
  await pick.getByLabel('Source and unreserved stock').selectOption(fixture.wh);
  await pick.getByLabel('Pick quantity').fill('2');
  await pick.getByLabel('Requested destination').fill('Review destination');
  await pick.getByLabel('Intended recipient').fill(customer);
  await pick.getByLabel('Recipient phone').fill('000');
  await button(pick, 'Confirm pick quantity').click();
  await success('Pick list started');
  const batch = prep.locator('details[id]').filter({ hasText: order });
  await batch.locator('summary').first().click();
  await batch.getByLabel(/Inspection notes/).fill('Packaging torn');
  await button(batch, 'Record inspection').click();
  await batch.locator('summary').first().filter({ hasText: 'Inspection failed' }).waitFor();
  for (const label of [
    'Correct SKU',
    'Correct quantity',
    'Visible condition acceptable',
    'Packaging condition acceptable',
  ])
    await batch.getByLabel(label).check();
  await batch.getByLabel(/Inspection notes/).fill('Repacked and checked');
  await button(batch, 'Record inspection').click();
  await button(batch, 'Mark packed and ready').click();
  await batch.getByLabel('Driver or collector').fill('Test driver');
  await batch.getByLabel('Contact number').fill('000');
  await batch.getByLabel('Assigned delivery date').fill('2099-10-01');
  await button(batch, 'Assign driver').click();
  await batch.getByLabel(/Warehouse handed/).check();
  await batch.getByLabel('Pickup document reference').fill('PICK-' + suffix);
  await button(batch, 'Confirm pickup and dispatch').click();
  await success('dispatch posted');
  await batch.getByLabel('Actual recipient').fill('Test recipient');
  await batch.getByLabel('Signed handover reference').fill('SIGNED-' + suffix);
  await batch.getByLabel('Signed document', { exact: true }).setInputFiles({
    name: 'review.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jH0AAAAAASUVORK5CYII=',
      'base64',
    ),
  });
  await button(batch, 'Complete signed handover').click();
  await success('Signed customer handover recorded');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await nav('Showroom Orders');
  await page.locator('.live-order-filters select').selectOption('all');
  await page.getByLabel('Find order').fill(order);
  await button(page, 'View order ' + order).click();
  await page.getByText('Driver pickup confirmed', { exact: true }).waitFor();
  await page.getByText('Signed document attached', { exact: true }).waitFor();
  assert.match(await page.locator('.live-order-status').innerText(), /delivered/i);
  assert.ok(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    'Mobile page overflows',
  );
  await nav('Receipts & Transfers');
  const requests = section('Transfer requests');
  await requests.getByText('Request a room transfer', { exact: true }).click();
  const request = requests.locator('form').first();
  await request.getByLabel('SKU and product').selectOption(fixture.p);
  await request.getByLabel('From', { exact: true }).selectOption(fixture.wh);
  await request.getByLabel('To', { exact: true }).selectOption(fixture.sr);
  await request.getByLabel('Requested quantity').fill('3');
  const reference = 'MOVE-' + suffix;
  await request.getByLabel('Request reference').fill(reference);
  await request.getByLabel('Reason', { exact: true }).fill('Review showroom count');
  await button(request, 'Submit request').click();
  await success('Transfer requested');
  const reviewed = requests.locator('details[id]').filter({ hasText: reference });
  await reviewed.locator('summary').click();
  await button(reviewed, 'Approve').click();
  await button(reviewed, 'Issue approved stock').click();
  const physical = section('Transfer register');
  const shipment = physical.getByRole('row').filter({ hasText: reference });
  await button(shipment, 'Confirm arrival').click();
  await physical.getByLabel('Sellable units that arrived').fill('2');
  await physical.getByLabel('Explain any shortage or damage').fill('One unit missing on arrival');
  await button(physical, 'Record arrival').click();
  await success('Arrival recorded');
  await reviewed.getByText(/Outstanding in transit or discrepancy 1/).waitFor();
  await nav('Dashboard');
  await page.locator('summary').filter({ hasText: 'Exceptions · Transfer discrepancies' }).click();
  await button(section('Work queues'), reference).click();
  assert.match(await shipment.innerText(), /One unit missing on arrival/);
  assert.deepEqual(errors, []);
  console.log(
    'Pass: quotation, lost-response retry, payment, failed/repeated inspection, packing, pickup, dispatch, private upload, signed delivery, refresh, mobile order timeline, transfer request, short receipt and dashboard drill-down.',
  );
} catch (error) {
  console.error('Failed requests:', failures);
  console.error('Visible alerts:', await page.getByRole('alert').allTextContents());
  throw error;
} finally {
  await browser.close();
}
