// Run only against the isolated local review.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
const b = await chromium.launch({ channel: 'chrome' });
const p = await b.newPage();
const errors = [];
p.on('pageerror', (e) => errors.push(e.message));
try {
  await p.goto('http://127.0.0.1:56430/#sales');
  await p.getByRole('heading', { name: 'Sales', exact: true }).waitFor();
  assert.equal(await p.getByRole('navigation').getByRole('button', { name: 'More', exact: true }).count(), 0);
  await p.goto('http://127.0.0.1:56430/#more');
  await p.getByRole('heading', { name: 'Dashboard', exact: true }).waitFor();
  assert.equal(new URL(p.url()).hash, '#dashboard');
  await p.getByRole('navigation').getByRole('button', { name: 'Products', exact: true }).click();
  assert.equal(await p.getByRole('button', { name: '+ Add product', exact: true }).count(), 0);
  await p.getByRole('button', { name: 'Catalogue administration', exact: true }).click();
  await p.getByRole('button', { name: '+ Add product', exact: true }).waitFor();
  await p.getByRole('navigation').getByRole('button', { name: 'Warehouse', exact: true }).click();
  await p.getByRole('button', { name: 'Opening counts', exact: true }).click();
  await p.getByRole('heading', { name: 'Verified opening stock', exact: true }).waitFor();
  await p.getByRole('navigation').getByRole('button', { name: 'Warehouse', exact: true }).click();
  await p.getByRole('button', { name: 'Receive stock', exact: true }).click();
  assert.equal(await p.getByLabel('Source company').inputValue(), 'Maison Debrah');
  assert.equal(await p.getByLabel('Source company').getAttribute('readonly'), '');
  assert.equal(await p.getByRole('heading', { name: 'Transfer register', exact: true }).count(), 0);
  await p.getByRole('button', { name: 'Receipt records', exact: true }).click();
  await p.getByRole('heading', { name: 'Warehouse receipt register', exact: true }).waitFor();
  await p.getByRole('navigation').getByRole('button', { name: 'Finance', exact: true }).click();
  await p.getByRole('button', { name: 'Payment records', exact: true }).click();
  await p.getByRole('columnheader', { name: 'Amount', exact: true }).waitFor();
  await p.getByRole('navigation').getByRole('button', { name: 'Sales', exact: false }).click();
  await p.getByLabel('Show', { exact: true }).selectOption('all');
  await p.getByLabel('Find order').fill('Review customer');
  const row = p.locator('tbody tr').first();
  const order = await row.locator('td').first().innerText();
  await row.getByRole('button', { name: 'View order', exact: true }).click();
  assert.equal(await p.locator('.header-loc-selector').isVisible(), false);
  await p.getByRole('button', { name: 'Payments', exact: true }).click();
  await p.getByRole('heading', { name: 'Finance', exact: true }).waitFor();
  assert.equal(await p.getByRole('heading', { name: 'Order timeline', exact: true }).count(), 0);
  await p.getByRole('button', { name: 'Back to order', exact: true }).click();
  await p.getByRole('button', { name: 'Documents', exact: true }).click();
  await p.getByRole('button', { name: 'Back to order', exact: true }).click();
  await p.getByRole('button', { name: 'Back to Sales', exact: true }).click();
  assert.equal(await p.getByLabel('Find order').inputValue(), 'Review customer');
  assert.equal(await p.getByLabel('Show', { exact: true }).inputValue(), 'all');
  assert.ok((await p.locator('tbody').innerText()).includes(order));
  await p.getByRole('button', { name: 'New order', exact: true }).click();
  await p.getByRole('heading', { name: 'Create customer order', exact: true }).waitFor();
  assert.equal(await p.getByRole('heading', { name: 'Orders', exact: true }).count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    'Pass: catalogue administration, fixed company receipt, separate registers, finance history, documents, direct order task, hidden stock selector and retained Sales filters.',
  );
} finally {
  await b.close();
}
