import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculateGrowth } from '../src/modules/folders/growth.js';
import { makeFolder, type Investment } from '../src/modules/folders/model.js';

const first = '2026-12-01T13:00:00.000Z';
const second = '2026-12-02T13:00:00.000Z';
const third = '2026-12-03T13:00:00.000Z';
const fourth = '2026-12-04T13:00:00.000Z';

function portfolio() {
  const folder = makeFolder({ id:'a', name:'A' }, 'Mudanza', 'ARS', '500.000');
  folder.members.push({ id:'b', name:'B' }, { id:'c', name:'C' });
  const own: Investment = {
    id:'own', kind:'own', symbol:'AL30', quantity:'1000', holder:'a',
    currency:'ARS', contributions:{ a:'1' }, price:'200', asOf:first,
  };
  folder.investments.push(own, {
    ...own, id:'joint', kind:'shared', quantity:'500', contributions:{ a:'60000', b:'40000' },
  });
  return folder;
}

test('groups a refresh and separates new capital from gains across purchases of the same symbol', () => {
  const folder = portfolio();
  folder.investments.push({
    ...folder.investments[1], id:'later', holder:'b', quantity:'100', contributions:{ a:'5000', b:'15000' },
  });
  const { total, members, investments } = calculateGrowth(folder, [
    { investmentId:'own', recordedAt:first, value:'200000' },
    { investmentId:'joint', recordedAt:first, value:'100000' },
    { investmentId:'own', recordedAt:second, value:'220000' },
    { investmentId:'joint', recordedAt:second, value:'110000' },
    { investmentId:'later', recordedAt:third, value:'20000' },
    { investmentId:'own', recordedAt:fourth, value:'180000' },
  ]);
  assert.deepEqual(total.points, [
    { recordedAt:first, value:'300000.00', basis:'300000.00', gain:'0.00', percent:'0.00' },
    { recordedAt:second, value:'330000.00', basis:'300000.00', gain:'30000.00', percent:'10.00' },
    { recordedAt:third, value:'350000.00', basis:'320000.00', gain:'30000.00', percent:'9.38' },
    { recordedAt:fourth, value:'310000.00', basis:'320000.00', gain:'-10000.00', percent:'-3.13' },
  ]);
  assert.equal(investments.get('joint')?.points.at(-1)?.gain, '10000.00');
  assert.equal(investments.get('later')?.points.at(-1)?.gain, '0.00');
  assert.deepEqual(members.get('a')?.points.at(-1),
    { recordedAt:fourth, value:'251000.00', basis:'265000.00', gain:'-14000.00', percent:'-5.28' });
  assert.deepEqual(members.get('b')?.points.at(-1),
    { recordedAt:third, value:'59000.00', basis:'55000.00', gain:'4000.00', percent:'7.27' });
  assert.deepEqual(members.get('c')?.points, []);
});

test('pending prices affect only participants and cent rounding matches the displayed shares', () => {
  const folder = portfolio();
  folder.investments[1].contributions = { a:'5', b:'5' };
  const { total, members, investments } = calculateGrowth(folder, [
    { investmentId:'own', recordedAt:first, value:null },
    { investmentId:'joint', recordedAt:first, value:'10.01' },
    { investmentId:'own', recordedAt:second, value:'10' },
    { investmentId:'joint', recordedAt:third, value:null },
    { investmentId:'joint', recordedAt:fourth, value:'9.99' },
  ]);
  assert.deepEqual(total.points[0], { recordedAt:first, value:null, basis:null, gain:null, percent:null });
  assert.equal(members.get('a')?.points[0].value, null);
  assert.equal(members.get('b')?.points[0].value, '5.00');
  assert.equal(investments.get('own')?.points[1].gain, '0.00');
  assert.equal(members.get('a')?.points[1].value, '15.01');
  assert.deepEqual(total.points[2], { recordedAt:third, value:null, basis:'20.00', gain:null, percent:null });
  assert.deepEqual(total.points[3], { recordedAt:fourth, value:'19.99', basis:'20.00', gain:'-0.01', percent:'-0.05' });
  assert.equal(members.get('b')?.points.at(-1)?.gain, '-0.01');
});
