import test from 'node:test';
import assert from 'node:assert/strict';

const values=new Map();
globalThis.localStorage={getItem:k=>values.has(k)?values.get(k):null,setItem:(k,v)=>values.set(k,String(v)),removeItem:k=>values.delete(k)};
globalThis.window={dispatchEvent(){},CustomEvent:class {constructor(type,detail){this.type=type;this.detail=detail?.detail;}}};
const {store}=await import('../js/store.js');
const {balanceProposal}=await import('../js/rules.js');
const copy=()=>store.snapshot();

test.beforeEach(()=>{store.reset();});

test('deadline add, update, delete and validation',()=>{
  const first=store.addDeadline({title:'Test major',course:'dbms',type:'assignment',weight:'minor',day:0,due:'2026-12-14T17:00'});
  assert.equal(first.ok,true);assert.ok(store.snapshot().deadlines.some(d=>d.title==='Test major'));
  const id=first.deadline.id;
  assert.equal(store.updateDeadline(id,{title:'Renamed'}).ok,true);
  store.deleteDeadline(id);assert.equal(store.snapshot().deadlines.some(d=>d.id===id),false);
  assert.equal(store.addDeadline({title:'',course:'dbms',weight:'minor',day:0}).ok,false);
});

test('personal task add/edit/delete and conflict',()=>{
  const added=store.addPersonalTask('Review algorithms',1,{slot:6,duration:60});
  assert.equal(added.ok,true);
  const id=added.deadline.id;
  assert.equal(store.updatePersonalTask(id,{day:2,slot:6,title:'Updated review'}).ok,true);
  assert.equal(store.updatePersonalTask(id,{slot:0,day:0}).ok,false);
  assert.equal(store.deletePersonalTask(id),true);
});

test('free-period booking, duplicate, waitlist and cancellation promotion',()=>{
  const full=store.bookFreePeriod('fp2','Project');
  assert.equal(full.ok,true);assert.equal(full.waitlisted,true);
  assert.equal(store.bookFreePeriod('fp2','Club').ok,false);
  store.cancelBooking('fp2','s7');
  const promoted=store.snapshot().freePeriods.find(p=>p.id==='fp2');
  assert.equal(promoted.bookings.some(b=>b.student==='s1'),true);
  const open=store.bookFreePeriod('fp3','Self-Study');
  assert.equal(open.ok,true);assert.equal(open.waitlisted||false,false);
  store.cancelBooking('fp3');
  assert.equal(store.snapshot().freePeriods.find(p=>p.id==='fp3').bookings.length,0);
});

test('attendance and preferences persist',()=>{
  assert.equal(store.updateAttendance('dbms',24,18).ok,true);
  assert.equal(store.get().courses.find(c=>c.id==='dbms').attendance.present,18);
  store.setPreference('dsa','B');
  assert.equal(store.get().preferences.find(p=>p.course==='dsa').section,'B');
});

test('swap request, cancel and processed decision',()=>{
  const r=store.requestSwap({course:'dsa',classId:'c1',from:{day:0,slot:0},to:{day:1,slot:6},reason:'Medical appointment',section:'A'});
  assert.equal(r.ok,true);
  const id=r.swap.id;
  assert.equal(store.requestSwap({course:'dsa',classId:'c1',from:{day:0,slot:0},to:{day:1,slot:6},reason:'Duplicate',section:'A'}).ok,false);
  assert.equal(store.cancelSwap(id),undefined);
  const confirmed=store.snapshot().swaps.find(x=>x.id===id);
  assert.equal(confirmed.status,'Cancelled');
  assert.equal(store.decideSwap(id,'approve').ok,false);
});

test('balance apply moves only personal tasks',()=>{
  const proposal=balanceProposal(store.get());
  const before=copy().timetable.map(x=>({...x}));
  store.applyBalance(proposal.moves);
  assert.deepEqual(store.snapshot().timetable,before);
});
