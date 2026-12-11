import argon2 from 'argon2';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { pool } from '../db.js';

const accounts = [
  ['student', 'student', 'demo.student@flexitime.demo', 'Demo Student', 'SEED_STUDENT_PASSWORD', '1RV24CS042'],
  ['faculty1', 'faculty', 'demo.faculty1@flexitime.demo', 'Demo Faculty 1', 'SEED_FACULTY_PASSWORD', null],
  ['faculty2', 'faculty', 'demo.faculty2@flexitime.demo', 'Demo Faculty 2', 'SEED_FACULTY2_PASSWORD', null],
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
      if (usn) await client.query('INSERT INTO student_profiles(user_id,usn,batch,semester) VALUES($1,$2,$3,$4) ON CONFLICT(user_id) DO NOTHING', [id,usn,'CSE-F',4]);
      if (key === 'faculty1' || key === 'faculty2') await client.query('INSERT INTO faculty_profiles(user_id) VALUES($1) ON CONFLICT DO NOTHING', [id]);
    }
    await client.query('INSERT INTO courses(code,name,faculty_id) VALUES ($1,$2,$3),($4,$5,$6) ON CONFLICT(code) DO UPDATE SET faculty_id=EXCLUDED.faculty_id', ['CS401','Data Structures and Algorithms',ids.faculty1,'CS402','Database Management Systems',ids.faculty2]);
    // Transfer legacy and custom demo-course availability along with ownership.
    await client.query(`UPDATE class_slot_offerings o SET faculty_id=c.faculty_id
      FROM courses c WHERE c.id=o.course_id AND c.code IN ('CS401','CS402')`);
    const courses = await client.query('SELECT id,code FROM courses WHERE code IN ($1,$2)', ['CS401','CS402']);
    await client.query("UPDATE courses SET credits=CASE code WHEN 'CS401' THEN 4 WHEN 'CS402' THEN 3 ELSE credits END WHERE code IN ('CS401','CS402')");
    for (const course of courses.rows) {
      await client.query('INSERT INTO sections(course_id,name,capacity,enrolled) VALUES($1,$2,$3,$4) ON CONFLICT(course_id,name) DO NOTHING', [course.id,'A',60,1]);
      const section = await client.query('SELECT id FROM sections WHERE course_id=$1 AND name=$2', [course.id,'A']);
      await client.query('INSERT INTO student_enrollments(student_id,course_id,section_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [ids.student,course.id,section.rows[0].id]);
      const days = course.code === 'CS401' ? [0,2] : [1,3];
      for (const day of days) await client.query('INSERT INTO timetable_entries(course_id,section_id,weekday,slot,span,room) VALUES($1,$2,$3,$4,1,$5) ON CONFLICT(section_id,weekday,slot) DO NOTHING',[course.id,section.rows[0].id,day,course.code==='CS401'?1:3,course.code==='CS401'?'B-204':'C-108']);
      const entry = await client.query('SELECT id FROM timetable_entries WHERE course_id=$1 AND section_id=$2 ORDER BY weekday,slot LIMIT 1',[course.id,section.rows[0].id]);
      await client.query('UPDATE student_enrollments SET timetable_entry_id=$1 WHERE student_id=$2 AND course_id=$3 AND timetable_entry_id IS NULL',[entry.rows[0].id,ids.student,course.id]);
    }
    // Published demo slots make each course's credit-based weekly class target schedulable.
    await client.query(`INSERT INTO class_slot_offerings(course_id,faculty_id,weekday,slot,span,capacity,room,is_default)
      SELECT c.id,c.faculty_id,v.weekday,v.slot,1,60,v.room,true FROM courses c
      JOIN (VALUES ('CS401',4,1,'B-204'),('CS401',5,1,'B-204'),('CS402',0,3,'C-108')) v(code,weekday,slot,room) ON v.code=c.code
      ON CONFLICT(course_id,weekday,slot) DO UPDATE SET faculty_id=EXCLUDED.faculty_id,is_default=true,capacity=EXCLUDED.capacity,room=EXCLUDED.room`);
    if (reset) {
      await client.query("DELETE FROM deadlines WHERE seed_key LIKE 'demo:%' OR (created_by=$1 AND batch='CSE-F' AND title='Demo assessment' AND seed_key IS NULL)", [ids.faculty1]);
      await client.query('DELETE FROM swap_requests WHERE student_id=$1', [ids.student]);
      await client.query('DELETE FROM schedule_overrides WHERE student_id=$1', [ids.student]);
      await client.query('DELETE FROM free_period_bookings WHERE student_id=$1', [ids.student]);
      await client.query('DELETE FROM activity_registrations WHERE student_id=$1', [ids.student]);
      await client.query('DELETE FROM personal_tasks WHERE student_id=$1', [ids.student]);
      await client.query('DELETE FROM attendance_records WHERE student_id=$1', [ids.student]);
      await client.query('DELETE FROM notifications WHERE user_id IN ($1,$2,$3,$4)', [ids.student,ids.faculty1,ids.faculty2,ids.coordinator]);
      await client.query('DELETE FROM wellbeing_checkins WHERE student_id=$1', [ids.student]);
      await client.query('DELETE FROM poll_responses WHERE student_id=$1', [ids.student]);
      await client.query('UPDATE rules SET max_major_per_day=1,min_free_periods=2,swap_window_hours=24,monthly_swap_quota=3,min_attendance=75,capacity_buffer=2,max_consecutive=3,updated_by=$1,updated_at=now() WHERE id=true',[ids.coordinator]);
    }
    const legacy = await client.query("SELECT id FROM deadlines WHERE created_by=$1 AND batch='CSE-F' AND title='Demo assessment' AND seed_key IS NULL", [ids.faculty1]);
    if (legacy.rowCount) await client.query('DELETE FROM deadlines WHERE id=ANY($1::uuid[])', [legacy.rows.map(x=>x.id)]);
    const week = (await client.query("SELECT to_char(date_trunc('week', now() AT TIME ZONE 'Asia/Kolkata'),'YYYY-MM-DD') AS monday")).rows[0].monday;
    const dbms = courses.rows.find(c => c.code === 'CS402');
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
