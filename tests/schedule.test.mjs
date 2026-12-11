import test from 'node:test';
import assert from 'node:assert/strict';
import {slotsOverlap,validateMeetingSelection} from '../server/scheduling.js';

test('timetable collision detection catches intersecting spans only on the same day',()=>{
  assert.equal(slotsOverlap({weekday:1,slot:2,span:2},{weekday:1,slot:3,span:1}),true);
  assert.equal(slotsOverlap({weekday:1,slot:2,span:1},{weekday:1,slot:3,span:1}),false);
  assert.equal(slotsOverlap({weekday:1,slot:2,span:2},{weekday:2,slot:2,span:2}),false);
  assert.equal(slotsOverlap({weekday:1,slot:6,span:2},{weekday:1,slot:7,span:1}),true);
});

test('students choose one available time for every required weekly meeting',()=>{
  assert.equal(validateMeetingSelection([{meeting_number:1},{meeting_number:2},{meeting_number:3},{meeting_number:4}],4),true);
  assert.equal(validateMeetingSelection([{meeting_number:1},{meeting_number:2},{meeting_number:2},{meeting_number:4}],4),false);
  assert.equal(validateMeetingSelection([{meeting_number:1},{meeting_number:2},{meeting_number:3}],4),false);
});
