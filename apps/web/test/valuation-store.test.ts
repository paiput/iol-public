import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeFolder, type Investment, type Portfolio } from '../src/modules/folders/model.js';
import { Store } from '../src/modules/folders/store.js';
import { testDatabase } from './database.js';

const owner = { id:'a', name:'A' };
const holding: Investment = {
  id:'first', kind:'own', symbol:'AL30', holder:owner.id, quantity:'2.5', price:'1.002', currency:'ARS',
  asOf:'2026-10-01T00:00:00.000Z', positionKey:'bond', contributions:{a:'1'},
};

test('starts legacy history on adoption and preserves changes, pending quotes and the local trading day', async context => {
  const db = await testDatabase(context);
  const start = '2026-12-11T23:00:00.000Z';
  context.mock.timers.enable({apis:['Date'],now:Date.parse(start)});
  const folder = makeFolder(owner,'Mudanza','ARS','');
  folder.investments.push(holding);
  const store = new Store(db);
  await store.newProfile(owner.name,owner.id);
  await db.run('INSERT INTO iolx.folders(id,data) VALUES($1,$2)',folder.id,JSON.stringify(folder));
  await store.backfillValuations();
  assert.deepEqual(await store.valuationHistory(folder.id),[{investmentId:'first',recordedAt:start,value:'2.51'}]);
  const refresh = (price: string | null) => store.savePortfolio(owner.id,{
    asOf:new Date().toISOString(), total:null, purchases:[], operationsAvailable:false,
    positions:[{key:'bond',symbol:'AL30',currency:'ARS',quantity:'10',price}],
  });
  context.mock.timers.tick(2 * 3600000);
  await refresh('1.002');
  await refresh('2');
  await refresh(null);
  await refresh('2');
  context.mock.timers.tick(3 * 3600000);
  await store.rename(owner.id,'B');
  await store.backfillValuations();
  assert.deepEqual((await store.valuationHistory(folder.id)).map(sample => sample.value),['2.51','5.00',null,'5.00']);
  await refresh('2');
  assert.equal((await store.valuationHistory(folder.id)).length,5);
});

test('records only the lot value in folder currency and rolls back history with failed portfolio updates', async context => {
  const db = await testDatabase(context);
  const store = new Store(db);
  const person = await store.newProfile(owner.name,owner.id);
  const folder = makeFolder(person,'Mudanza','ARS','');
  folder.investments.push(holding,{...holding,id:'second',positionKey:undefined,currency:'USD',price:'5'});
  await store.save(folder);
  const initial = await store.valuationHistory(folder.id);
  assert.deepEqual(initial.map(sample => sample.value),['2.51',null]);
  assert.deepEqual(await store.valuationHistory('other'),[]);
  const snapshot: Portfolio = {
    asOf:new Date().toISOString(), total:'10', purchases:[], operationsAvailable:false,
    positions:[{key:'bond',symbol:'AL30',currency:'ARS',quantity:'10',price:'1'}],
  };
  await db.exec('ALTER TABLE iolx.folder_valuations ADD CONSTRAINT reject_new_sample CHECK (false) NOT VALID');
  await assert.rejects(store.savePortfolio(person.id,snapshot),/reject_new_sample/);
  assert.equal(await store.portfolio(person.id),undefined);
  assert.equal((await store.folders())[0].investments[0].price,holding.price);
  assert.deepEqual(await store.valuationHistory(folder.id),initial);
});
