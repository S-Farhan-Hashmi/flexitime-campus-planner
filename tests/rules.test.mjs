import test from 'node:test';
import assert from 'node:assert/strict';
import {seed} from '../js/seed.js';
import {dayScore,allScores,validateDeadline,countMajor,attendanceInfo,validateSwap,balanceProposal} from '../js/rules.js';
import {evaluateSwapTarget} from '../server/rules/index.js';

const copy=()=>structuredClone(seed);

test('workload: empty day is balanced and score is clamped',()=>{
  const s=copy();s.timetable=[];s.deadlines=[];s.freePeriods=[];
  assert.equal(dayScore(s,0).score,0);
  s.timetable=[{id:'x',day:0,slot:0,course:'dsa',span:7},{id:'y',day:0,slot:0,course:'dbmslab',span:2}];
  assert.ok(dayScore(s,0).score<=100);
});

test('workload: normal, overloaded, and classification boundaries',()=>{
  const s=copy();
  const normal=dayScore(s,1);assert.ok(normal.score>=0&&normal.score<=100);
  assert.equal(normal.label,normal.score>=75?'Overloaded':normal.score>=48?'Busy':'Balanced');
  assert.ok(dayScore(s,3).score>=75);
  assert.equal(allScores(s).length,6);
});

test('deadline: first/second major, minor, edit exception, and alternatives',()=>{
  const s=copy();
  const first={id:'new',title:'First major',day:0,weight:'major',due:'2026-12-14T17:00'};
  assert.equal(validateDeadline(s,first).ok,true);
  const second={id:'new',title:'Second major',day:3,weight:'major',due:'2026-12-17T17:00'};
  const blocked=validateDeadline(s,second);assert.equal(blocked.ok,false);assert.ok(blocked.alternatives.length<=3);
  const existing=s.deadlines.find(d=>d.id==='d1');assert.equal(validateDeadline(s,{...existing,id:'d1',day:3,weight:'major'}).ok,false);
  assert.equal(validateDeadline(s,{id:'x',title:'Minor',day:3,weight:'minor',due:'2026-12-17T17:00'}).ok,true);
  assert.equal(validateDeadline(s,{title:'',day:3,weight:'minor'}).ok,false);
  assert.equal(validateDeadline(s,{title:'Bad',day:99,weight:'minor',due:'bad'}).ok,false);
  assert.equal(countMajor(s,3,'d1'),2);
});

test('attendance: normal, zero, safe absence and recovery',()=>{
  const course={attendance:{held:24,present:18}};
  assert.equal(attendanceInfo(course,75).pct,75);
  assert.equal(attendanceInfo({attendance:{held:0,present:0}},75).pct,100);
  assert.equal(attendanceInfo(course,75).canMiss,0);
  assert.equal(attendanceInfo({attendance:{held:24,present:17}},75).need,4);
  assert.ok(attendanceInfo({attendance:{held:24,present:21}},75).canMiss>0);
});

test('swap: valid, occupied, duplicate, missing and invalid target',()=>{
  const s=copy();
  const valid={course:'dsa',classId:'c1',student:'Arjun Mehta',from:{day:0,slot:0},to:{day:1,slot:6},section:'A',status:'Requested'};
  assert.equal(validateSwap(s,valid).ok,true);
  assert.equal(validateSwap(s,{...valid,to:{day:0,slot:0}}).ok,false);
  assert.equal(validateSwap(s,{...valid,to:{day:1,slot:2}}).ok,false);
  assert.equal(validateSwap(s,{...valid,course:'missing'}).ok,false);
  assert.equal(validateSwap(s,{...valid,classId:'missing'}).ok,false);
  assert.equal(validateSwap(s,{...valid,status:'Confirmed'}).ok,false);
});

test('balance: proposal is conservative and never moves official entries',()=>{
  const s=copy();const proposal=balanceProposal(s);
  assert.ok(proposal.before.length===6);
  assert.ok(proposal.after.length===6);
  assert.ok(proposal.moves.every(m=>m.oldDay>=0&&m.oldDay<=5&&m.proposedDay>=0&&m.proposedDay<=4));
  assert.equal(s.timetable.some(x=>x.personal),false);
});

test('server swap target checks overlap and consecutive-class policy',()=>{
  const classes=[{weekday:1,slot:1,span:1},{weekday:1,slot:3,span:1},{weekday:1,slot:4,span:1}];
  assert.equal(evaluateSwapTarget(classes,{weekday:1,slot:3,maxConsecutive:3}).ok,false);
  assert.equal(evaluateSwapTarget(classes,{weekday:1,slot:0,maxConsecutive:3}).ok,true);
  assert.deepEqual(evaluateSwapTarget(classes,{weekday:1,slot:2,maxConsecutive:2}),{ok:false,reason:'That move would create 4 consecutive classes (limit 2).'});
});
