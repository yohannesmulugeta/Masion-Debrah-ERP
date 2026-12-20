import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeProductStock } from '../src/live/inventorySummary.ts';

test('product inventory sums areas without treating an unrecorded area as a confirmed zero', () => {
  const products = [{ id: 'sofa', sku: 'SOFA', name: 'Sofa' }, { id: 'chair', sku: 'CHAIR', name: 'Chair' }];
  const balances = [
    { product_id: 'sofa', location_id: 'wh', sellable_on_hand: 5, active_reserved: 2, damaged_count: 1, quarantine_count: 0 },
    { product_id: 'sofa', location_id: 'sr1', sellable_on_hand: 3, active_reserved: 1, damaged_count: 0, quarantine_count: 1 },
  ];
  const [sofa, chair] = summarizeProductStock(products, balances);
  assert.deepEqual({ onHand: sofa.onHand, reserved: sofa.reserved, available: sofa.available,
    damaged: sofa.damaged, quarantine: sofa.quarantine },
  { onHand: 8, reserved: 3, available: 5, damaged: 1, quarantine: 1 });
  assert.equal(sofa.byArea.get('wh')?.sellable_on_hand, 5);
  assert.equal(sofa.byArea.has('sr2'), false);
  assert.equal(chair.onHand, 0);
  assert.equal(chair.byArea.size, 0);
  const [warehouseOnly] = summarizeProductStock(products, balances, 'wh');
  assert.equal(warehouseOnly.available, 3);
  assert.equal(warehouseOnly.byArea.has('sr1'), false);
});
