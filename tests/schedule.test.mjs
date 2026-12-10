import test from 'node:test';
import assert from 'node:assert/strict';
import {slotsOverlap} from '../server/scheduling.js';

test('timetable collision detection catches intersecting spans only on the same day',()=>{
  assert.equal(slotsOverlap({weekday:1,slot:2,span:2},{weekday:1,slot:3,span:1}),true);
  assert.equal(slotsOverlap({weekday:1,slot:2,span:1},{weekday:1,slot:3,span:1}),false);
  assert.equal(slotsOverlap({weekday:1,slot:2,span:2},{weekday:2,slot:2,span:2}),false);
  assert.equal(slotsOverlap({weekday:1,slot:6,span:2},{weekday:1,slot:7,span:1}),true);
});
