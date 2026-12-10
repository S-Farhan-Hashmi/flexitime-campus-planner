export async function enrollStudentInCampusSchedule(client, { userId, batch = 'CSE-F', semester = 1, usn }) {
  const studentUsn = usn || `STU-${userId.slice(0, 12).toUpperCase()}`;
  await client.query(
    'INSERT INTO student_profiles(user_id,usn,batch,semester) VALUES($1,$2,$3,$4) ON CONFLICT(user_id) DO UPDATE SET batch=EXCLUDED.batch,semester=EXCLUDED.semester',
    [userId, studentUsn, batch, semester]
  );
  // Every student starts with the published courses and section timetable for their batch.
  await client.query(`
    INSERT INTO student_enrollments(student_id,course_id,section_id,timetable_entry_id)
    SELECT $1,c.id,s.id,(SELECT te.id FROM timetable_entries te WHERE te.course_id=c.id AND te.section_id=s.id ORDER BY te.weekday,te.slot LIMIT 1)
    FROM courses c JOIN sections s ON s.course_id=c.id
    WHERE s.name='A'
    ON CONFLICT(student_id,course_id) DO NOTHING
  `, [userId]);
  // Seed a complete default timetable for accounts while preserving all
  // subsequently published teacher availability as student-selectable options.
  await client.query(`
    INSERT INTO student_schedule_choices(student_id,course_id,offering_id)
    SELECT e.student_id,e.course_id,o.id
    FROM student_enrollments e
    JOIN class_slot_offerings o ON o.course_id=e.course_id AND o.is_default=true AND o.active=true
    WHERE e.student_id=$1
    ON CONFLICT(student_id,offering_id) DO NOTHING
  `, [userId]);
}
