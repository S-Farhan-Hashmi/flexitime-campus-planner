import argon2 from 'argon2';
import { pool } from '../db.js';

const forceReset = process.argv.includes('--reset');
const accounts = [
  ['student', 'demo.student@flexitime.demo', 'Demo Student', 'SEED_STUDENT_PASSWORD', '1RV24CS042'],
  ['faculty', 'demo.faculty@flexitime.demo', 'Demo Faculty', 'SEED_FACULTY_PASSWORD', null],
  ['coordinator', 'demo.coordinator@flexitime.demo', 'Demo Coordinator', 'SEED_COORDINATOR_PASSWORD', null],
];
const client = await pool.connect();
try {
  await client.query('BEGIN');
  const ids = {};
  for (const [role,email,name,passwordKey,usn] of accounts) {
    const password = process.env[passwordKey];
    if (!password || password.length < 12) throw new Error(`${passwordKey} must be set to at least 12 characters.`);
    const existing = await client.query('SELECT id FROM users WHERE email=$1', [email]);
    let id = existing.rows[0]?.id;
    if (!id) {
      const hash = await argon2.hash(password, { type: argon2.argon2id });
      const made = await client.query('INSERT INTO users(role,email,password_hash,name) VALUES($1,$2,$3,$4) RETURNING id', [role,email,hash,name]);
      id = made.rows[0].id;
    }
    ids[role] = id;
    if (usn) await client.query('INSERT INTO student_profiles(user_id,usn,batch,semester) VALUES($1,$2,$3,$4) ON CONFLICT(user_id) DO NOTHING', [id,usn,'CSE-F',4]);
    if (role === 'faculty') await client.query('INSERT INTO faculty_profiles(user_id) VALUES($1) ON CONFLICT DO NOTHING', [id]);
  }
  await client.query('INSERT INTO courses(code,name,faculty_id) VALUES ($1,$2,$3),($4,$5,$6) ON CONFLICT(code) DO NOTHING', ['CS401','Data Structures and Algorithms',ids.faculty,'CS402','Database Management Systems',ids.faculty]);
  const courses = await client.query('SELECT id,code FROM courses WHERE code IN ($1,$2)', ['CS401','CS402']);
  for (const course of courses.rows) {
    await client.query('INSERT INTO sections(course_id,name,capacity,enrolled) VALUES($1,$2,$3,$4) ON CONFLICT(course_id,name) DO NOTHING', [course.id,'A',60,1]);
    const section = await client.query('SELECT id FROM sections WHERE course_id=$1 AND name=$2', [course.id,'A']);
    await client.query('INSERT INTO student_enrollments(student_id,course_id,section_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [ids.student,course.id,section.rows[0].id]);
  }
  const existingDemo = await client.query('SELECT 1 FROM deadlines WHERE batch=$1 LIMIT 1', ['CSE-F']);
  if (forceReset || !existingDemo.rowCount) {
    await client.query('DELETE FROM deadlines WHERE batch=$1', ['CSE-F']);
    const weeks = await client.query("SELECT date_trunc('week', now() AT TIME ZONE 'Asia/Kolkata')::date AS monday");
    const monday = weeks.rows[0].monday;
    const mondayKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(monday);
    const dbms = courses.rows.find(c => c.code === 'CS402');
    for (const offset of [3,3,3,1]) {
      const major = offset !== 1;
      const dueDate = new Date(`${mondayKey}T00:00:00Z`);
      dueDate.setUTCDate(dueDate.getUTCDate() + offset);
      await client.query('INSERT INTO deadlines(course_id,batch,title,type,weight,due_at,created_by) VALUES($1,$2,$3,$4,$5,$6::date::timestamp AT TIME ZONE \'Asia/Kolkata\',$7)', [dbms.id,'CSE-F',major ? 'Demo assessment' : 'Weekly quiz',major ? 'assessment' : 'quiz',major ? 'major' : 'minor',dueDate.toISOString().slice(0,10),ids.faculty]);
    }
    await client.query('INSERT INTO attendance_records(student_id,course_id,held,present) VALUES($1,$2,24,18) ON CONFLICT(student_id,course_id) DO UPDATE SET held=24,present=18', [ids.student,dbms.id]);
  }
  await client.query('COMMIT');
  console.log(forceReset ? 'Demo accounts and current-week demo data are ready.' : 'Demo accounts and initial demo data are ready.');
} catch (error) { await client.query('ROLLBACK'); console.error(error.message); process.exitCode = 1; }
finally { client.release(); await pool.end(); }
