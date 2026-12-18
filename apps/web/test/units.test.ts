import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatQuantity, normalizeQuantity } from '../src/modules/folders/allocation.js';
import { positionsWithRemainingUnits, recordInvestment } from '../src/modules/folders/investments.js';
import { makeFolder, summarize } from '../src/modules/folders/model.js';
import { Store } from '../src/modules/folders/store.js';
import { testDatabase } from './database.js';

test('reads Argentine thousands and preserves fractional holdings in the editable quantity', () => {
  assert.equal(normalizeQuantity('1.000'), normalizeQuantity('1000'));
  assert.equal(normalizeQuantity('1.000,5'), '1000.5');
  assert.equal(normalizeQuantity('1,5'), '1.5');
  assert.equal(normalizeQuantity('0.001'), '0.001');
  for (const quantity of ['1.234', '1000000.00000001', '0.125']) {
    assert.equal(normalizeQuantity(formatQuantity(quantity)), quantity);
  }
  for (const invalid of ['1.00.000', '1,000.50', '-1', '0', '0,000000001']) {
    assert.equal(normalizeQuantity(invalid), null);
  }
});

test('shares one thousand units and checks the exact remainder on the next joint purchase', async context => {
  const store = new Store(await testDatabase(context));
  const owner = await store.newProfile('A', 'a');
  const folder = makeFolder(owner, 'Mudanza', 'ARS', '500.000');
  folder.members.push(await store.newProfile('B', 'b'));
  const positions = [{ key:'bond', symbol:'AL30', currency:'ARS', price:'200', quantity:'1500.125' }];
  await store.savePortfolio(owner.id, {
    asOf:new Date().toISOString(), total:'300025', positions, purchases:[], operationsAvailable:false,
  });
  await recordInvestment(store, folder, owner.id, new URLSearchParams({kind:'own',position:'bond',quantity:'1.000'}));
  assert.equal(summarize(folder, owner.id).mine, '200000.00');
  const [{remaining}] = positionsWithRemainingUnits(positions, await store.folders(), owner.id);
  assert.equal(remaining, '500.125');
  const purchase = new URLSearchParams({
    kind:'shared', holder:'a', symbol:'AL30', currency:'ARS', quantity:'1.000',
    'share-a':'60.000', 'share-b':'40000',
  });
  await assert.rejects(recordInvestment(store, folder, owner.id, purchase), /500,125 unidades/);
  purchase.set('quantity', formatQuantity(remaining));
  await recordInvestment(store, folder, owner.id, purchase);
  assert.equal(summarize(folder, owner.id).total, '300025.00');
  assert.equal(summarize(folder, 'b').mine, '40010.00');
});
