import assert from 'node:assert/strict';
import pg from 'pg';
import { randomUUID } from 'node:crypto';

const {Pool}=pg,base=process.env.SMOKE_URL||'http://127.0.0.1:8000';
const pool=new Pool({connectionString:process.env.DATABASE_URL});
const cookieOf=res=>(res.headers.get('set-cookie')||'').split(';')[0];
async function csrf(){const r=await fetch(`${base}/api/auth/csrf`);assert.equal(r.status,200);return {token:(await r.json()).csrfToken,cookie:cookieOf(r)}}
async function roleSession(role){const s=await csrf(),r=await fetch(`${base}/api/auth/demo-login`,{method:'POST',headers:{'content-type':'application/json','x-csrf-token':s.token,cookie:s.cookie},body:JSON.stringify({role})});assert.equal(r.status,200,`demo ${role} login`);return {cookie:cookieOf(r),csrf:(await r.json()).csrfToken}}
async function studentSession(name){const s=await csrf(),email=`${randomUUID()}@smoke.flexitime.test`,password='CampusSmoke2026';const r=await fetch(`${base}/api/auth/signup`,{method:'POST',headers:{'content-type':'application/json','x-csrf-token':s.token,cookie:s.cookie},body:JSON.stringify({name,email,password})});assert.equal(r.status,201,'student signup');return {cookie:cookieOf(r),csrf:(await r.json()).csrfToken}}
async function api(session,path,options={}){const headers={cookie:session.cookie,...(options.method&&options.method!=='GET'?{'x-csrf-token':session.csrf,'content-type':'application/json'}:{}),...(options.headers||{})};return fetch(`${base}${path}`,{...options,headers})}
async function jsonOk(session,path,options){const r=await api(session,path,options);const data=await r.json();assert.ok(r.ok,`${path} returned ${r.status}: ${JSON.stringify(data)}`);return data}

try{
  const {runSeed}=await import('../server/seed/run.js');await runSeed();await runSeed();
  const seeds=await pool.query("SELECT seed_key,count(*)::int n FROM deadlines WHERE seed_key LIKE 'demo:%' GROUP BY seed_key ORDER BY seed_key");assert.equal(seeds.rows.length,4,'four stable seeded deadline keys');assert.ok(seeds.rows.every(x=>x.n===1),'seed never duplicates deadlines');
  const student=await roleSession('student');
  const week=await jsonOk(student,'/api/workspace/week');
  const byDay=new Map();for(const d of week.deadlines)byDay.set(d.due_date,(byDay.get(d.due_date)||0)+1);
  const monday=new Date(`${String(week.weekStart).slice(0,10)}T00:00:00Z`),tuesday=new Date(monday);tuesday.setUTCDate(tuesday.getUTCDate()+1);const thursday=new Date(monday);thursday.setUTCDate(thursday.getUTCDate()+3);
  assert.equal(byDay.get(tuesday.toISOString().slice(0,10)),1,'one light Tuesday item');
  assert.equal(byDay.get(thursday.toISOString().slice(0,10)),3,'three major Thursday deadlines');
  assert.equal((await api(student,'/api/workspace/users')).status,403,'student is denied coordinator user data');
  assert.equal((await api(student,'/api/deadlines',{method:'POST',headers:{'content-type':'application/json'},body:'{}'})).status,403,'student is denied faculty deadline writes');

  const faculty=await roleSession('faculty');
  assert.equal((await api(faculty,'/api/workspace/analytics')).status,403,'faculty is denied coordinator analytics');
  const courses=await jsonOk(faculty,'/api/workspace/courses');assert.ok(courses.courses.length);
  const faculty2=await roleSession('faculty2');
  const courses2=await jsonOk(faculty2,'/api/workspace/courses');
  assert.ok(courses.courses.some(item=>item.code==='CS401'),'faculty 1 owns the first demo course');
  assert.ok(courses2.courses.some(item=>item.code==='CS402'),'faculty 2 owns the second demo course');
  const mondayNext=new Date(monday);mondayNext.setUTCDate(monday.getUTCDate()+7);const futureThursday=new Date(mondayNext);futureThursday.setUTCDate(mondayNext.getUTCDate()+3);
  const dueAt=`${futureThursday.toISOString().slice(0,10)}T10:30:00.000Z`,course=courses.courses.find(item=>item.code==='CS401');
  const deadline={courseId:course.id,batch:'CSE-F',title:'Smoke test major',type:'assessment',weight:'major',dueAt};
  assert.equal((await api(faculty,'/api/deadlines',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(deadline)})).status,201,'faculty schedules own deadline');
  const clash=await api(faculty,'/api/deadlines',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...deadline,title:'Second smoke test major'})});
  assert.equal(clash.status,409,'major-deadline clash is rejected');assert.equal((await clash.json()).alternatives.length,3,'three alternatives returned');

  const a=await studentSession('Smoke Student A'),b=await studentSession('Smoke Student B');
  const newSlot=await api(faculty,'/api/schedule/availability',{method:'POST',body:JSON.stringify({courseId:course.id,weekday:3,slot:6,span:1,capacity:30,room:'Smoke room'}),headers:{'content-type':'application/json','x-csrf-token':faculty.csrf}});
  const slotResult={status:newSlot.status,body:await newSlot.json()};
  assert.equal(slotResult.status,201,'faculty can publish an additional non-overlapping slot');
  const studentChoices=await jsonOk(a,'/api/schedule/choices'),courseChoices=studentChoices.courses.find(item=>item.id===course.id);
  const selectedIds=courseChoices.selectedOfferingIds.slice(0,3).concat(slotResult.body.offering.id);
  assert.equal(selectedIds.length,4,'student can choose the number of slots required by the course');
  assert.equal((await api(a,`/api/schedule/choices/${course.id}`,{method:'PUT',body:JSON.stringify({offeringIds:selectedIds}),headers:{'content-type':'application/json','x-csrf-token':a.csrf}})).status,200,'student can choose the published alternatives');
  const cancelled=slotResult.body.offering.id;
  assert.equal((await api(faculty,`/api/schedule/availability/${cancelled}`,{method:'DELETE',headers:{'x-csrf-token':faculty.csrf}})).status,200,'faculty can cancel a slot selected by students');
  const afterCancellation=await jsonOk(a,'/api/schedule/choices');
  assert.ok(!afterCancellation.courses.find(item=>item.id===course.id).offerings.some(item=>item.id===cancelled),'cancelled slot is no longer offered to students');
  assert.ok(!afterCancellation.courses.find(item=>item.id===course.id).selectedOfferingIds.includes(cancelled),'cancellation removes the student’s selection and frees capacity');
  const studentWeek=await jsonOk(a,'/api/workspace/week');
  assert.ok(!studentWeek.classes.some(item=>item.id===cancelled),'cancelled slot disappears from the student timetable');
  const notices=await jsonOk(a,'/api/workspace/notifications');
  assert.ok(notices.notifications.some(item=>item.title==='Class cancelled: CS401'),'affected student is notified');
  const defaultSlot=(await pool.query('SELECT id FROM class_slot_offerings WHERE course_id=$1 AND id=ANY($2::uuid[]) AND is_default=true AND active=true LIMIT 1',[course.id,selectedIds])).rows[0];
  assert.ok(defaultSlot,'student has a selected default slot');
  assert.equal((await api(faculty,`/api/schedule/availability/${defaultSlot.id}`,{method:'DELETE',headers:{'x-csrf-token':faculty.csrf}})).status,200,'faculty can cancel a default slot too');
  assert.ok(!((await jsonOk(a,'/api/schedule/choices')).courses.find(item=>item.id===course.id).selectedOfferingIds).includes(defaultSlot.id),'cancelled default slot is removed from the student selection');
  await runSeed();
  const stillInactive=await pool.query('SELECT active FROM class_slot_offerings WHERE id=$1',[defaultSlot.id]);
  assert.equal(stillInactive.rows[0].active,false,'startup seeding does not resurrect faculty-cancelled default slots');
  const free=await jsonOk(a,'/api/workspace/free-periods');const period=free.periods[0];assert.ok(period);
  await pool.query('UPDATE free_periods SET capacity=1 WHERE id=$1',[period.id]);
  const bookings=await Promise.all([a,b].map((s,i)=>api(s,`/api/workspace/free-periods/${period.id}/book`,{method:'POST',body:JSON.stringify({category:`Study ${i}`}),headers:{'content-type':'application/json','x-csrf-token':s.csrf}})));
  const bookingResults=await Promise.all(bookings.map(async r=>({status:r.status,body:await r.json()})));
  assert.ok(bookingResults.every(x=>x.status===201),'both requests are accepted as seat or waitlist');assert.equal(bookingResults.filter(x=>x.body.waitlisted).length,1,'exactly one student is waitlisted for the single seat');
  const waitSession=bookingResults[0].body.waitlisted?a:b,seatSession=bookingResults[0].body.waitlisted?b:a;
  assert.equal((await api(seatSession,`/api/workspace/free-periods/${period.id}/book`,{method:'DELETE',headers:{'x-csrf-token':seatSession.csrf}})).status,200,'seat holder can cancel');
  const promoted=await jsonOk(waitSession,'/api/workspace/free-periods');const promotedPeriod=promoted.periods.find(x=>x.id===period.id);assert.equal(Number(promotedPeriod.booked),1,'the cancelled seat is filled');assert.equal(Number(promotedPeriod.waiting),0,'the waitlist has advanced');assert.equal(promotedPeriod.mine,true,'the waitlisted account now owns the seat');

  const coordinator=await roleSession('coordinator');
  assert.ok((await jsonOk(coordinator,'/api/workspace/users')).users.length>=3);
  assert.ok((await jsonOk(coordinator,'/api/workspace/analytics')).users.length);
  assert.equal((await api(coordinator,'/api/workspace/demo/reset',{method:'POST',body:'{}',headers:{'content-type':'application/json','x-csrf-token':coordinator.csrf}})).status,200,'coordinator resets the demo');
  const bad=await csrf();
  for(let attempt=0;attempt<5;attempt++){const denied=await fetch(`${base}/api/auth/login`,{method:'POST',headers:{'content-type':'application/json','x-csrf-token':bad.token,cookie:bad.cookie},body:JSON.stringify({email:'demo.student@flexitime.demo',password:'WrongPassword2026'})});assert.equal(denied.status,401,'bad password is rejected')}
  const locked=await pool.query("SELECT failed_login_attempts,locked_until>now() locked FROM users WHERE email='demo.student@flexitime.demo'");
  assert.ok(locked.rows[0].failed_login_attempts>=5&&locked.rows[0].locked,'login lockout is persisted in PostgreSQL');
  console.log('Smoke checks passed: idempotent seed, weekday distribution, role boundaries, deadline clash, single-seat waitlist promotion, coordinator reset and persisted login lockout.');
} finally { await pool.end(); }
