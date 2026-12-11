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
  const facultyCourses=await jsonOk(faculty,'/api/workspace/courses');assert.ok(facultyCourses.courses.length);
  const faculty2=await roleSession('faculty2');
  const courses2=await jsonOk(faculty2,'/api/workspace/courses');
  const faculty3=await roleSession('faculty3');
  const courses3=await jsonOk(faculty3,'/api/workspace/courses');
  const faculty4=await roleSession('faculty4');
  const faculty5=await roleSession('faculty5');
  const faculty6=await roleSession('faculty6');
  const faculty7=await roleSession('faculty7');
  const coordinator=await roleSession('coordinator');
  const catalog=await jsonOk(coordinator,'/api/schedule/faculty-courses');
  const courses={courses:catalog.courses};
  const expected=[['MATH',4],['DSA',4],['ADLD',4],['OS',4],['QUANTUM',3],['ELECTIVES',3],['DTL',1]];
  assert.deepEqual(courses.courses.map(x=>[x.code,Number(x.credits)]).sort(),expected.slice().sort(),'the requested course catalog and weekly requirements are present');
  const staffCourses=[facultyCourses,courses2,courses3,...await Promise.all([faculty4,faculty5,faculty6,faculty7].map(s=>jsonOk(s,'/api/workspace/courses')))];
  assert.deepEqual(staffCourses.map(result=>result.courses.reduce((sum,item)=>sum+Number(item.credits),0)),[4,4,4,4,3,3,1],'every demo faculty is assigned no more than four classes per week');
  for(const [index,code] of ['MATH','DSA','ADLD','OS','QUANTUM','ELECTIVES','DTL'].entries())assert.ok(staffCourses[index].courses.some(item=>item.code===code),`${code} has its own demo faculty`);
  const mondayNext=new Date(monday);mondayNext.setUTCDate(monday.getUTCDate()+7);const futureThursday=new Date(mondayNext);futureThursday.setUTCDate(mondayNext.getUTCDate()+3);
  const dueAt=`${futureThursday.toISOString().slice(0,10)}T10:30:00.000Z`,course=courses.courses.find(item=>item.code==='MATH');
  const deadline={courseId:course.id,batch:'CSE-F',title:'Smoke test major',type:'assessment',weight:'major',dueAt};
  assert.equal((await api(faculty,'/api/deadlines',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(deadline)})).status,201,'faculty schedules own deadline');
  const clash=await api(faculty,'/api/deadlines',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...deadline,title:'Second smoke test major'})});
  assert.equal(clash.status,409,'major-deadline clash is rejected');assert.equal((await clash.json()).alternatives.length,3,'three alternatives returned');

  const a=await studentSession('Smoke Student A'),b=await studentSession('Smoke Student B');
  const mCourse=courses.courses.find(item=>item.code==='MATH');
  const initialA=await jsonOk(a,'/api/schedule/choices'),initialB=await jsonOk(b,'/api/schedule/choices');
  const mA=initialA.courses.find(item=>item.id===mCourse.id),mB=initialB.courses.find(item=>item.id===mCourse.id);
  assert.equal(mA.selectedOfferingIds.length,4,'new student gets four default Maths meetings');
  const weekly=await jsonOk(a,'/api/schedule/weekly-attendance');assert.equal(weekly.total.required,23,'new student sees course-credit attendance targets');
  const openCell=(await pool.query(`SELECT d.weekday,d.slot FROM generate_series(0,5) d(weekday) CROSS JOIN generate_series(0,7) s(slot)
    WHERE NOT EXISTS(SELECT 1 FROM class_slot_offerings o WHERE o.active=true AND o.weekday=d.weekday AND o.slot<s.slot+1 AND o.slot+o.span>s.slot)
    ORDER BY d.weekday,s.slot LIMIT 1`)).rows[0];
  assert.ok(openCell,'at least one free teacher time is available');
  const published=await api(faculty,'/api/schedule/availability',{method:'POST',body:JSON.stringify({courseId:mCourse.id,meetingNumber:1,weekday:openCell.weekday,slot:openCell.slot,span:1,capacity:30,room:'Smoke room'}),headers:{'content-type':'application/json','x-csrf-token':faculty.csrf}});
  const publishBody=await published.json();assert.equal(published.status,201,`faculty can publish a selected numbered slot: ${JSON.stringify(publishBody)}`);
  const refreshed=await jsonOk(a,'/api/schedule/choices');const mOptions=refreshed.courses.find(item=>item.id===mCourse.id).offerings;
  const fromId=mA.selectedOfferingIds.find(id=>mA.offerings.find(o=>o.id===id)?.meetingNumber===1);
  const to=mOptions.find(o=>o.meetingNumber===1&&o.id!==fromId&&o.enrolled<o.capacity);assert.ok(to,'student has an available alternative for that weekly class');
  const request=await jsonOk(a,'/api/schedule/swaps',{method:'POST',body:JSON.stringify({courseId:mCourse.id,fromOfferingId:fromId,toOfferingId:to.id,reason:'Conflicts with a campus activity'}),headers:{'content-type':'application/json','x-csrf-token':a.csrf}});
  assert.ok(request.swap.id,'student can request a swap to a published alternative');
  assert.equal((await api(faculty,`/api/schedule/swaps/${request.swap.id}/decision`,{method:'POST',body:JSON.stringify({decision:'approve'}),headers:{'content-type':'application/json','x-csrf-token':faculty.csrf}})).status,200,'the course faculty can approve a valid swap');
  const afterSwapA=(await jsonOk(a,'/api/schedule/choices')).courses.find(item=>item.id===mCourse.id);
  const afterSwapB=(await jsonOk(b,'/api/schedule/choices')).courses.find(item=>item.id===mCourse.id);
  assert.ok(afterSwapA.selectedOfferingIds.includes(to.id)&&!afterSwapA.selectedOfferingIds.includes(fromId),'approval changes the requesting student timetable');
  assert.deepEqual(afterSwapB.selectedOfferingIds,mB.selectedOfferingIds,'approval does not change another student timetable');
  const notices=await jsonOk(a,'/api/workspace/notifications');assert.ok(notices.notifications.some(item=>item.title==='Class slot swap approved'),'affected student is notified');
  await runSeed();
  const remainsPublished=await pool.query('SELECT 1 FROM class_slot_offerings WHERE id=$1 AND active=true',[publishBody.offering.id]);assert.ok(remainsPublished.rowCount,'startup seed preserves newly published faculty availability');  const free=await jsonOk(a,'/api/workspace/free-periods');const period=free.periods[0];assert.ok(period);
  await pool.query('UPDATE free_periods SET capacity=1 WHERE id=$1',[period.id]);
  const bookings=await Promise.all([a,b].map((s,i)=>api(s,`/api/workspace/free-periods/${period.id}/book`,{method:'POST',body:JSON.stringify({category:`Study ${i}`}),headers:{'content-type':'application/json','x-csrf-token':s.csrf}})));
  const bookingResults=await Promise.all(bookings.map(async r=>({status:r.status,body:await r.json()})));
  assert.ok(bookingResults.every(x=>x.status===201),'both requests are accepted as seat or waitlist');assert.equal(bookingResults.filter(x=>x.body.waitlisted).length,1,'exactly one student is waitlisted for the single seat');
  const waitSession=bookingResults[0].body.waitlisted?a:b,seatSession=bookingResults[0].body.waitlisted?b:a;
  assert.equal((await api(seatSession,`/api/workspace/free-periods/${period.id}/book`,{method:'DELETE',headers:{'x-csrf-token':seatSession.csrf}})).status,200,'seat holder can cancel');
  const promoted=await jsonOk(waitSession,'/api/workspace/free-periods');const promotedPeriod=promoted.periods.find(x=>x.id===period.id);assert.equal(Number(promotedPeriod.booked),1,'the cancelled seat is filled');assert.equal(Number(promotedPeriod.waiting),0,'the waitlist has advanced');assert.equal(promotedPeriod.mine,true,'the waitlisted account now owns the seat');

  assert.ok((await jsonOk(coordinator,'/api/workspace/users')).users.length>=3);
  assert.ok((await jsonOk(coordinator,'/api/workspace/analytics')).users.length);
  const assignment=await jsonOk(coordinator,'/api/schedule/faculty-courses');
  const mathsFaculty=assignment.faculty.find(x=>x.email==='demo.faculty1@flexitime.demo');
  const dsaCourse=assignment.courses.find(x=>x.code==='DSA');
  assert.equal((await api(coordinator,`/api/schedule/faculty-courses/${dsaCourse.id}`,{method:'PUT',body:JSON.stringify({facultyId:mathsFaculty.id}),headers:{'content-type':'application/json','x-csrf-token':coordinator.csrf}})).status,409,'coordinator cannot assign a faculty member more than four weekly classes');
  assert.equal((await api(coordinator,'/api/workspace/demo/reset',{method:'POST',body:'{}',headers:{'content-type':'application/json','x-csrf-token':coordinator.csrf}})).status,200,'coordinator resets the demo');
  const bad=await csrf();
  for(let attempt=0;attempt<5;attempt++){const denied=await fetch(`${base}/api/auth/login`,{method:'POST',headers:{'content-type':'application/json','x-csrf-token':bad.token,cookie:bad.cookie},body:JSON.stringify({email:'demo.student@flexitime.demo',password:'WrongPassword2026'})});assert.equal(denied.status,401,'bad password is rejected')}
  const locked=await pool.query("SELECT failed_login_attempts,locked_until>now() locked FROM users WHERE email='demo.student@flexitime.demo'");
  assert.ok(locked.rows[0].failed_login_attempts>=5&&locked.rows[0].locked,'login lockout is persisted in PostgreSQL');
  console.log('Smoke checks passed: idempotent seed, new course catalog, role boundaries, deadline clash, published faculty slot, student-only approved swap, attendance targets, single-seat waitlist promotion, coordinator reset and persisted login lockout.');
} finally { await pool.end(); }
