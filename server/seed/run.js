import argon2 from 'argon2';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { pool } from '../db.js';
import { enrollStudentInCampusSchedule } from '../students/default-enrollment.js';

const accounts = [
  ['student', 'student', 'demo.student@flexitime.demo', 'Demo Student', 'SEED_STUDENT_PASSWORD', '1RV24CS042'],
  ['faculty1', 'faculty', 'demo.faculty1@flexitime.demo', 'Demo Faculty · Maths', 'SEED_FACULTY_PASSWORD', null],
  ['faculty2', 'faculty', 'demo.faculty2@flexitime.demo', 'Demo Faculty · DSA', 'SEED_FACULTY2_PASSWORD', null],
  ['faculty3', 'faculty', 'demo.faculty3@flexitime.demo', 'Demo Faculty · ADLD', 'SEED_FACULTY3_PASSWORD', null],
  ['faculty4', 'faculty', 'demo.faculty4@flexitime.demo', 'Demo Faculty · OS', 'SEED_FACULTY4_PASSWORD', null],
  ['faculty5', 'faculty', 'demo.faculty5@flexitime.demo', 'Demo Faculty · Quantum', 'SEED_FACULTY5_PASSWORD', null],
  ['faculty6', 'faculty', 'demo.faculty6@flexitime.demo', 'Demo Faculty · Electives', 'SEED_FACULTY6_PASSWORD', null],
  ['faculty7', 'faculty', 'demo.faculty7@flexitime.demo', 'Demo Faculty · DTL', 'SEED_FACULTY7_PASSWORD', null],
  ['coordinator', 'coordinator', 'demo.coordinator@flexitime.demo', 'Demo Coordinator', 'SEED_COORDINATOR_PASSWORD', null],
];

export async function runSeed({ reset = false } = {}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`UPDATE users SET email='demo.faculty1@flexitime.demo',name='Demo Faculty 1'
      WHERE email='demo.faculty@flexitime.demo'
        AND NOT EXISTS(SELECT 1 FROM users WHERE email='demo.faculty1@flexitime.demo')`);
    const ids = {};
    for (const [key,role,email,name,passwordKey,usn] of accounts) {
      const existing = await client.query('SELECT id FROM users WHERE email=$1', [email]);
      let id = existing.rows[0]?.id;
      if (!id) {
        const password = process.env[passwordKey];
        if (!password || password.length < 12) throw new Error(`${passwordKey} must be set to at least 12 characters for a new demo account.`);
        const hash = await argon2.hash(password, { type: argon2.argon2id });
        id = (await client.query('INSERT INTO users(role,email,password_hash,name) VALUES($1,$2,$3,$4) RETURNING id', [role,email,hash,name])).rows[0].id;
      }
      ids[key] = id;
      await client.query('UPDATE users SET role=$2,name=$3 WHERE id=$1',[id,role,name]);
      if (usn) await client.query('INSERT INTO student_profiles(user_id,usn,batch,semester) VALUES($1,$2,$3,$4) ON CONFLICT(user_id) DO NOTHING', [id,usn,'CSE-F',4]);
      if (key.startsWith('faculty')) await client.query('INSERT INTO faculty_profiles(user_id) VALUES($1) ON CONFLICT DO NOTHING', [id]);
    }
    const demoFaculty=Array.from({length:7},(_,index)=>ids[`faculty${index+1}`]);
    await client.query(`UPDATE courses SET faculty_id=CASE code
      WHEN 'MATH' THEN $1::uuid WHEN 'DSA' THEN $2::uuid WHEN 'ADLD' THEN $3::uuid
      WHEN 'OS' THEN $4::uuid WHEN 'QUANTUM' THEN $5::uuid WHEN 'ELECTIVES' THEN $6::uuid WHEN 'DTL' THEN $7::uuid END
      WHERE faculty_id IS NULL OR faculty_id=ANY($8::uuid[])`,[...demoFaculty,demoFaculty]);
    await client.query(`UPDATE class_slot_offerings o SET faculty_id=c.faculty_id
      FROM courses c WHERE c.id=o.course_id AND c.faculty_id IS NOT NULL`);
    const courses=(await client.query(`SELECT id,code,name,credits,faculty_id FROM courses
      ORDER BY array_position(ARRAY['MATH','DSA','ADLD','OS','QUANTUM','ELECTIVES','DTL']::text[],code)`)).rows;
    for(const course of courses){
      await client.query('INSERT INTO sections(course_id,name,capacity,enrolled) VALUES($1,\'A\',500,0) ON CONFLICT(course_id,name) DO NOTHING',[course.id]);
    }
    const sessions=[];
    const occupied=new Set();
    const courseOrder=new Map(courses.map((course,index)=>[course.code,index]));
    for(const course of courses){
      for(let meeting=1;meeting<=Number(course.credits);meeting++){
        const weekday=meeting-1,slot=courseOrder.get(course.code),key=`${weekday}:${slot}`;
        occupied.add(key);sessions.push({course,meeting,weekday,slot,isDefault:true});
      }
    }
    // Give every required weekly meeting four distinct weekend alternatives.
    // Faculty accounts own one course apiece in the demo, so these options do
    // not overlap another meeting taught by the same faculty member. Different
    // courses may offer the same cells; the student collision check filters
    // conflicts against that student's other selected classes.
    const alternatives=Array.from({length:16},(_,index)=>({weekday:index<8?4:5,slot:index%8}));
    for(const meeting of sessions){
      const room=meeting.course.code==='DTL'?'Lab 1':'Room '+String.fromCharCode(65+courseOrder.get(meeting.course.code))+'-204';
      const meetingAlternatives=Array.from({length:4},(_,index)=>alternatives[((meeting.meeting-1)*4+index)%alternatives.length]);
      for(const option of [meeting,...meetingAlternatives.map(cell=>({...cell,course:meeting.course,meeting:meeting.meeting,isDefault:false}))]){
        await client.query(`INSERT INTO class_slot_offerings(course_id,faculty_id,meeting_number,weekday,slot,span,capacity,room,is_default)
          VALUES($1,$2,$3,$4,$5,1,500,$6,$7)
          ON CONFLICT(course_id,weekday,slot) DO NOTHING`,
        [meeting.course.id,meeting.course.faculty_id,meeting.meeting,option.weekday,option.slot,room,option.isDefault]);
      }
    }
    const students=await client.query("SELECT u.id,sp.batch,sp.semester,sp.usn FROM users u LEFT JOIN student_profiles sp ON sp.user_id=u.id WHERE u.role='student'");
    for(const student of students.rows){
      await enrollStudentInCampusSchedule(client,{userId:student.id,batch:student.batch||'CSE-F',semester:student.semester||1,usn:student.usn});
    }
    if (reset) {
      await client.query("DELETE FROM deadlines WHERE seed_key LIKE 'demo:%' OR (created_by=$1 AND batch='CSE-F' AND title='Demo assessment' AND seed_key IS NULL)", [ids.faculty1]);
      await client.query('DELETE FROM swap_requests WHERE student_id=$1', [ids.student]);
      await client.query('DELETE FROM student_slot_swap_requests WHERE student_id=$1', [ids.student]);
      await client.query('DELETE FROM schedule_overrides WHERE student_id=$1', [ids.student]);
      await client.query('DELETE FROM free_period_bookings WHERE student_id=$1', [ids.student]);
      await client.query('DELETE FROM activity_registrations WHERE student_id=$1', [ids.student]);
      await client.query('DELETE FROM personal_tasks WHERE student_id=$1', [ids.student]);
      await client.query('DELETE FROM attendance_records WHERE student_id=$1', [ids.student]);
      await client.query('DELETE FROM notifications WHERE user_id=ANY($1::uuid[])', [[ids.student,...demoFaculty,ids.coordinator]]);
      await client.query('DELETE FROM wellbeing_checkins WHERE student_id=$1', [ids.student]);
      await client.query('DELETE FROM poll_responses WHERE student_id=$1', [ids.student]);
      await client.query('UPDATE rules SET max_major_per_day=1,min_free_periods=2,swap_window_hours=24,monthly_swap_quota=3,min_attendance=75,capacity_buffer=2,max_consecutive=3,updated_by=$1,updated_at=now() WHERE id=true',[ids.coordinator]);
    }
    const legacy = await client.query("SELECT id FROM deadlines WHERE created_by=$1 AND batch='CSE-F' AND title='Demo assessment' AND seed_key IS NULL", [ids.faculty1]);
    if (legacy.rowCount) await client.query('DELETE FROM deadlines WHERE id=ANY($1::uuid[])', [legacy.rows.map(x=>x.id)]);
    const week = (await client.query("SELECT to_char(date_trunc('week', now() AT TIME ZONE 'Asia/Kolkata'),'YYYY-MM-DD') AS monday")).rows[0].monday;
    const dbms = courses.find(c => c.code === 'OS');
    const items = [
      ['quiz-tue', 'Systems reading check', 'quiz', 'minor', 1],
      ['major-thu-project', 'Data modelling project', 'project', 'major', 3],
      ['major-thu-lab', 'Database lab assessment', 'lab', 'major', 3],
      ['major-thu-exam', 'Systems design assessment', 'assessment', 'major', 3],
    ];
    for (const [key,title,type,weight,offset] of items) {
      await client.query(`INSERT INTO deadlines(course_id,batch,title,type,weight,due_at,created_by,seed_key)
        VALUES($1,'CSE-F',$2,$3,$4,($5::date + $6::int)::timestamp AT TIME ZONE 'Asia/Kolkata',$7,$8)
        ON CONFLICT(seed_key) DO UPDATE SET course_id=EXCLUDED.course_id,batch=EXCLUDED.batch,title=EXCLUDED.title,type=EXCLUDED.type,weight=EXCLUDED.weight,due_at=EXCLUDED.due_at,created_by=EXCLUDED.created_by,status='active'`,
      [dbms.id,title,type,weight,week,offset,ids.faculty2,`demo:${key}`]);
    }
    await client.query('INSERT INTO attendance_records(student_id,course_id,held,present) VALUES($1,$2,24,18) ON CONFLICT(student_id,course_id) DO UPDATE SET held=24,present=18,updated_at=now()', [ids.student,dbms.id]);
    for (const [weekday,slot,capacity] of [[0,5,12],[1,5,3],[2,6,12],[3,5,12],[4,5,12],[5,2,8]]) {
      await client.query('INSERT INTO free_periods(weekday,slot,capacity) VALUES($1,$2,$3) ON CONFLICT(weekday,slot) DO UPDATE SET capacity=EXCLUDED.capacity', [weekday,slot,capacity]);
    }
    await client.query("INSERT INTO activities(name,starts_at,points) VALUES('Campus coding club',(date_trunc('week',now() AT TIME ZONE 'Asia/Kolkata') + interval '3 days 10 hours') AT TIME ZONE 'Asia/Kolkata',10),('Design society meetup',(date_trunc('week',now() AT TIME ZONE 'Asia/Kolkata') + interval '4 days 11 hours') AT TIME ZONE 'Asia/Kolkata',5) ON CONFLICT(name,starts_at) DO NOTHING");
    await client.query('COMMIT');
    console.log(reset ? 'Demo data reset for the current Asia/Kolkata week.' : 'Demo accounts and current-week data are ready.');
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try { await runSeed({ reset: process.argv.includes('--reset') }); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
  finally { await pool.end(); }
}
