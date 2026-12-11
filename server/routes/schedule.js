import { Router } from 'express';
import { z } from 'zod';
import { pool, query } from '../db.js';
import { requireAuth, requireReady, requireRole } from '../auth/middleware.js';
import { slotsOverlap, validateMeetingSelection } from '../scheduling.js';

export const scheduleRouter = Router();
scheduleRouter.use(requireAuth, requireReady);
const transaction = async fn => {
  const client = await pool.connect();
  try { await client.query('BEGIN'); const value = await fn(client); await client.query('COMMIT'); return value; }
  catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
};
const fail = (status, message) => Object.assign(new Error(message), { status });

scheduleRouter.get('/faculty-courses', requireRole('coordinator'), async (_req,res,next) => {
  try {
    const [courses,faculty]=await Promise.all([
      query('SELECT id,code,name,faculty_id,credits FROM courses ORDER BY code'),
      query("SELECT id,name,email FROM users WHERE role='faculty' AND active=true ORDER BY name")
    ]);
    res.json({courses:courses.rows,faculty:faculty.rows});
  } catch(error) { next(error); }
});

scheduleRouter.put('/faculty-courses/:courseId', requireRole('coordinator'), async (req,res,next) => {
  const parsed=z.object({facultyId:z.string().uuid()}).safeParse(req.body);
  if(!parsed.success) return res.status(400).json({error:'Choose a faculty account.'});
  try {
    const course=await transaction(async client=>{
      await client.query("SELECT pg_advisory_xact_lock(hashtext('faculty-slots:'||$1))",[parsed.data.facultyId]);
      const faculty=await client.query("SELECT id FROM users WHERE id=$1 AND role='faculty' AND active=true",[parsed.data.facultyId]);
      if(!faculty.rowCount) throw fail(404,'Faculty account is unavailable.');
      const exists=await client.query('SELECT id,credits FROM courses WHERE id=$1 FOR UPDATE',[req.params.courseId]);
      if(!exists.rowCount) throw fail(404,'Course not found.');
      const load=await client.query('SELECT COALESCE(sum(credits),0)::int weekly_classes FROM courses WHERE faculty_id=$1 AND id<>$2',[parsed.data.facultyId,req.params.courseId]);
      if(Number(load.rows[0].weekly_classes)+Number(exists.rows[0].credits)>4) throw fail(409,'A faculty member may be assigned at most four required class meetings per week.');
      const clash=await client.query(`SELECT moving_course.code,existing_course.code other_code FROM class_slot_offerings moving
        JOIN class_slot_offerings existing ON existing.faculty_id=$1 AND existing.active=true AND existing.course_id<>moving.course_id
        AND existing.weekday=moving.weekday AND existing.slot<moving.slot+moving.span AND existing.slot+existing.span>moving.slot
        JOIN courses moving_course ON moving_course.id=moving.course_id
        JOIN courses existing_course ON existing_course.id=existing.course_id
        WHERE moving.course_id=$2 AND moving.active=true LIMIT 1`,[parsed.data.facultyId,req.params.courseId]);
      if(clash.rowCount) throw fail(409,`This faculty member is already booked during ${clash.rows[0].code}'s time slot.`);
      await client.query('INSERT INTO faculty_profiles(user_id) VALUES($1) ON CONFLICT(user_id) DO NOTHING',[parsed.data.facultyId]);
      const updated=await client.query('UPDATE courses SET faculty_id=$1 WHERE id=$2 RETURNING id,code,name,faculty_id',[parsed.data.facultyId,req.params.courseId]);
      await client.query('UPDATE class_slot_offerings SET faculty_id=$1 WHERE course_id=$2',[parsed.data.facultyId,req.params.courseId]);
      return updated.rows[0];
    });
    res.json({course});
  } catch(error) { res.status(error.status||500).json({error:error.status?error.message:'Could not assign faculty to this course.'}); }
});

scheduleRouter.get('/availability', requireRole('faculty'), async (req,res,next) => {
  try {
    const result = await query(`SELECT o.id,o.course_id,c.code,c.name,c.credits,o.weekday,o.slot,o.span,o.capacity,o.room,o.active,o.is_default,
      count(ch.student_id)::int enrolled
      FROM class_slot_offerings o JOIN courses c ON c.id=o.course_id
      LEFT JOIN student_schedule_choices ch ON ch.offering_id=o.id
      WHERE o.faculty_id=$1 GROUP BY o.id,c.code,c.name,c.credits ORDER BY c.code,o.weekday,o.slot`,[req.session.user.id]);
    const courses = await query('SELECT id,code,name,credits FROM courses WHERE faculty_id=$1 ORDER BY code',[req.session.user.id]);
    res.json({ offerings:result.rows,courses:courses.rows });
  } catch(error) { next(error); }
});

scheduleRouter.post('/availability', requireRole('faculty'), async (req,res,next) => {
  const parsed = z.object({courseId:z.string().uuid(),meetingNumber:z.number().int().min(1).max(12),weekday:z.number().int().min(0).max(5),slot:z.number().int().min(0).max(7),span:z.number().int().min(1).max(4).default(1),capacity:z.number().int().min(1).max(500),room:z.string().trim().max(80).default('TBA')}).refine(value=>value.slot+value.span<=8,{message:'Class time must finish by 16:00.'}).safeParse(req.body);
  if(!parsed.success) return res.status(400).json({error:'Choose a course, day, time and valid capacity.'});
  try {
    const offering = await transaction(async client => {
      await client.query("SELECT pg_advisory_xact_lock(hashtext('faculty-slots:'||$1))",[req.session.user.id]);
      const owner = await client.query('SELECT id,credits FROM courses WHERE id=$1 AND faculty_id=$2',[parsed.data.courseId,req.session.user.id]);
      if(!owner.rowCount) throw fail(403,'You can publish availability only for your own courses.');
      if(parsed.data.meetingNumber>Number(owner.rows[0].credits)) throw fail(400,`This course has ${owner.rows[0].credits} required weekly classes. Choose a meeting from 1 to ${owner.rows[0].credits}.`);
      const same = await client.query('SELECT id,span FROM class_slot_offerings WHERE course_id=$1 AND weekday=$2 AND slot=$3 FOR UPDATE',[parsed.data.courseId,parsed.data.weekday,parsed.data.slot]);
      const sameId = same.rows[0]?.id || null;
      if(sameId){
        const previous=await client.query('SELECT meeting_number FROM class_slot_offerings WHERE id=$1',[sameId]);
        if(Number(previous.rows[0].meeting_number)!==parsed.data.meetingNumber){
          const booked=await client.query('SELECT 1 FROM student_schedule_choices WHERE offering_id=$1 LIMIT 1',[sameId]);
          if(booked.rowCount) throw fail(409,'Students have selected this time for another weekly class. Keep its meeting number or cancel it first.');
        }
      }
      const collision = await client.query(`SELECT c.code,o.weekday,o.slot FROM class_slot_offerings o JOIN courses c ON c.id=o.course_id
        WHERE o.faculty_id=$1 AND o.active=true AND o.id IS DISTINCT FROM $2 AND o.weekday=$3
        AND o.slot < ($4::int + $5::int) AND o.slot+o.span > $4::int LIMIT 1`,[req.session.user.id,sameId,parsed.data.weekday,parsed.data.slot,parsed.data.span]);
      if(collision.rowCount) throw fail(409,`Teacher time conflict: ${collision.rows[0].code} is already scheduled in that time range.`);
      if(sameId){
        if(same.rows[0].span!==parsed.data.span){
          const booked=await client.query('SELECT count(*)::int n FROM student_schedule_choices WHERE offering_id=$1',[sameId]);
          if(booked.rows[0].n) throw fail(409,'This class slot already has students. Remove their selections before changing its duration.');
        }
        const updated=await client.query(`UPDATE class_slot_offerings SET meeting_number=$1,span=$2,capacity=$3,room=$4,active=true
          WHERE id=$5 AND capacity >= (SELECT count(*) FROM student_schedule_choices WHERE offering_id=$5) RETURNING *`,[parsed.data.meetingNumber,parsed.data.span,parsed.data.capacity,parsed.data.room,sameId]);
        if(!updated.rowCount) throw fail(409,'Capacity cannot be lower than the number of students already in this slot.');
        return updated.rows[0];
      }
      return (await client.query(`INSERT INTO class_slot_offerings(course_id,faculty_id,meeting_number,weekday,slot,span,capacity,room,is_default)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,false) RETURNING *`,[parsed.data.courseId,req.session.user.id,parsed.data.meetingNumber,parsed.data.weekday,parsed.data.slot,parsed.data.span,parsed.data.capacity,parsed.data.room])).rows[0];
    });
    res.status(201).json({offering});
  } catch(error) {
    if(!error.status) req.log?.error({err:error,facultyId:req.session.user.id,courseId:parsed.data.courseId},'Could not save faculty availability');
    res.status(error.status||500).json({error:error.status?error.message:'Could not save availability.'});
  }
});

scheduleRouter.delete('/availability/:id', requireRole('faculty'), async (req,res,next) => {
  try {
    const offering=await transaction(async client=>{
      const result=await client.query(`SELECT o.id,c.code,o.weekday,o.slot FROM class_slot_offerings o
        JOIN courses c ON c.id=o.course_id WHERE o.id=$1 AND o.faculty_id=$2 AND o.active=true FOR UPDATE OF o`,[req.params.id,req.session.user.id]);
      if(!result.rowCount) throw fail(404,'This class slot is not available to cancel.');
      const slot=result.rows[0];
      const weekday=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][slot.weekday];
      const time=`${String(8+slot.slot).padStart(2,'0')}:00`;
      await client.query(`INSERT INTO notifications(user_id,title,body)
        SELECT DISTINCT ch.student_id,$2,$3 FROM student_schedule_choices ch WHERE ch.offering_id=$1`,
      [slot.id,`Class cancelled: ${slot.code}`,`${slot.code} on ${weekday} at ${time} has been cancelled by faculty. Choose another available time if needed.`]);
      // Remove the cancelled enrolments too, so capacity is freed and a future
      // re-publication never silently restores a student's cancelled class.
      await client.query('DELETE FROM student_schedule_choices WHERE offering_id=$1',[slot.id]);
      await client.query('UPDATE class_slot_offerings SET active=false WHERE id=$1',[slot.id]);
      return slot;
    });
    res.json({ok:true,offeringId:offering.id});
  } catch(error) { next(error); }
});

scheduleRouter.get('/choices', requireRole('student'), async (req,res,next) => {
  try {
    const result=await query(`SELECT c.id course_id,c.code,c.name,c.credits,o.id offering_id,o.meeting_number,o.weekday,o.slot,o.span,o.capacity,o.room,
      (SELECT count(*)::int FROM student_schedule_choices all_choices WHERE all_choices.offering_id=o.id) enrolled,
      (mine.offering_id IS NOT NULL) selected
      FROM student_enrollments e JOIN courses c ON c.id=e.course_id
      LEFT JOIN class_slot_offerings o ON o.course_id=c.id AND o.active=true
      LEFT JOIN student_schedule_choices mine ON mine.student_id=e.student_id AND mine.offering_id=o.id
      WHERE e.student_id=$1 ORDER BY c.code,o.weekday,o.slot`,[req.session.user.id]);
    const byCourse=new Map();
    for(const row of result.rows){
      if(!byCourse.has(row.course_id)) byCourse.set(row.course_id,{id:row.course_id,code:row.code,name:row.name,credits:row.credits,offerings:[],selectedOfferingIds:[]});
      const course=byCourse.get(row.course_id);
      if(row.offering_id){course.offerings.push({id:row.offering_id,meetingNumber:row.meeting_number,weekday:row.weekday,slot:row.slot,span:row.span,capacity:row.capacity,room:row.room,enrolled:row.enrolled,selected:row.selected});if(row.selected)course.selectedOfferingIds.push(row.offering_id)}
    }
    res.json({courses:[...byCourse.values()]});
  } catch(error) { next(error); }
});

scheduleRouter.put('/choices/:courseId', requireRole('student'), async (req,res,next) => {
  const parsed=z.object({offeringIds:z.array(z.string().uuid()).min(1).max(12)}).safeParse(req.body);
  if(!parsed.success||new Set(parsed.data?.offeringIds||[]).size!==parsed.data?.offeringIds?.length) return res.status(400).json({error:'Select unique available class slots for this course.'});
  try {
    const saved=await transaction(async client=>{
      const studentId=req.session.user.id,courseId=req.params.courseId;
      await client.query("SELECT pg_advisory_xact_lock(hashtext('student-schedule:'||$1))",[studentId]);
      const enrollment=await client.query(`SELECT c.id,c.code,c.credits FROM student_enrollments e JOIN courses c ON c.id=e.course_id WHERE e.student_id=$1 AND c.id=$2`,[studentId,courseId]);
      if(!enrollment.rowCount) throw fail(404,'You are not enrolled in this course.');
      const course=enrollment.rows[0];
      if(parsed.data.offeringIds.length!==Number(course.credits)) throw fail(400,`Select exactly ${course.credits} weekly class slots for ${course.code}.`);
      const offerings=await client.query(`SELECT id,meeting_number,weekday,slot,span,capacity FROM class_slot_offerings
        WHERE course_id=$1 AND faculty_id=(SELECT faculty_id FROM courses WHERE id=$1) AND active=true AND id=ANY($2::uuid[])
        ORDER BY id FOR UPDATE`,[courseId,parsed.data.offeringIds]);
      if(offerings.rowCount!==parsed.data.offeringIds.length) throw fail(409,'One or more selected class slots are no longer available. Refresh and try again.');
      const slots=offerings.rows;
      if(!validateMeetingSelection(slots,Number(course.credits))) throw fail(400,`Choose one available time for each of the ${course.credits} weekly class meetings.`);
      for(let i=0;i<slots.length;i++) for(let j=i+1;j<slots.length;j++) if(slotsOverlap(slots[i],slots[j])) throw fail(409,'Your selected slots for this course overlap.');
      const clashes=await client.query(`SELECT c.code FROM student_schedule_choices ch JOIN class_slot_offerings existing ON existing.id=ch.offering_id
        JOIN courses c ON c.id=ch.course_id
        WHERE ch.student_id=$1 AND ch.course_id<>$2 AND EXISTS(SELECT 1 FROM class_slot_offerings selected
          WHERE selected.id=ANY($3::uuid[]) AND selected.weekday=existing.weekday
          AND selected.slot<existing.slot+existing.span AND selected.slot+selected.span>existing.slot) LIMIT 1`,[studentId,courseId,parsed.data.offeringIds]);
      if(clashes.rowCount) throw fail(409,`Student time conflict: this overlaps ${clashes.rows[0].code}.`);
      const legacy=await client.query(`SELECT c.code FROM student_enrollments e JOIN timetable_entries t ON t.course_id=e.course_id AND t.section_id=e.section_id
        LEFT JOIN schedule_overrides so ON so.student_id=e.student_id AND so.timetable_entry_id=t.id JOIN courses c ON c.id=e.course_id
        WHERE e.student_id=$1 AND e.course_id<>$2 AND NOT EXISTS(SELECT 1 FROM student_schedule_choices ch WHERE ch.student_id=e.student_id AND ch.course_id=e.course_id)
          AND EXISTS(SELECT 1 FROM class_slot_offerings selected WHERE selected.id=ANY($3::uuid[]) AND selected.weekday=COALESCE(so.weekday,t.weekday)
            AND selected.slot<t.slot+COALESCE(t.span,1) AND selected.slot+selected.span>COALESCE(so.slot,t.slot)) LIMIT 1`,[studentId,courseId,parsed.data.offeringIds]);
      if(legacy.rowCount) throw fail(409,`Student time conflict: this overlaps ${legacy.rows[0].code}.`);
      for(const offer of slots){
        const count=await client.query(`SELECT count(*)::int n FROM student_schedule_choices WHERE offering_id=$1 AND NOT(student_id=$2 AND course_id=$3)`,[offer.id,studentId,courseId]);
        if(count.rows[0].n>=offer.capacity) throw fail(409,`That slot is full (${offer.capacity} students). Choose another available time.`);
      }
      await client.query('DELETE FROM student_schedule_choices WHERE student_id=$1 AND course_id=$2',[studentId,courseId]);
      for(const offer of slots) await client.query('INSERT INTO student_schedule_choices(student_id,course_id,offering_id) VALUES($1,$2,$3)',[studentId,courseId,offer.id]);
      return {course:course.code,selected:slots.length};
    });
    res.json({ok:true,...saved});
  } catch(error) { res.status(error.status||500).json({error:error.status?error.message:'Could not save your timetable.'}); }
});

scheduleRouter.get('/swaps', async (req,res,next) => {
  if(!['student','faculty'].includes(req.session.user.role)) return res.status(403).json({error:'Only students and faculty can access class swap requests.'});
  try {
    const student=req.session.user.role==='student';
    const result=await query(`SELECT r.id,r.student_id,r.course_id,r.meeting_number,r.reason,r.status,r.decision_reason,r.created_at,
      c.code,c.name,u.name student_name,src.weekday from_weekday,src.slot from_slot,dst.weekday to_weekday,dst.slot to_slot,
      src.active from_active,dst.active to_active
      FROM student_slot_swap_requests r JOIN courses c ON c.id=r.course_id JOIN users u ON u.id=r.student_id
      JOIN class_slot_offerings src ON src.id=r.from_offering_id JOIN class_slot_offerings dst ON dst.id=r.to_offering_id
      WHERE ${student?'r.student_id':'c.faculty_id'}=$1
      ORDER BY (r.status='requested') DESC,r.created_at DESC LIMIT 100`,[req.session.user.id]);
    res.json({swaps:result.rows});
  } catch(error) { next(error); }
});

scheduleRouter.post('/swaps', requireRole('student'), async (req,res,next) => {
  const parsed=z.object({courseId:z.string().uuid(),fromOfferingId:z.string().uuid(),toOfferingId:z.string().uuid(),reason:z.string().trim().min(4).max(500)}).safeParse(req.body);
  if(!parsed.success) return res.status(400).json({error:'Choose your current class, an alternative time, and a short reason.'});
  if(parsed.data.fromOfferingId===parsed.data.toOfferingId) return res.status(400).json({error:'Choose a different available time for the swap.'});
  try {
    const created=await transaction(async client=>{
      const studentId=req.session.user.id;
      await client.query("SELECT pg_advisory_xact_lock(hashtext('student-schedule:'||$1))",[studentId]);
      const selected=await client.query(`SELECT c.id,c.code,c.faculty_id,c.credits,src.id from_id,src.meeting_number,src.weekday,src.slot,src.span
        FROM student_enrollments e JOIN courses c ON c.id=e.course_id
        JOIN student_schedule_choices ch ON ch.student_id=e.student_id AND ch.course_id=e.course_id
        JOIN class_slot_offerings src ON src.id=ch.offering_id
        WHERE e.student_id=$1 AND c.id=$2 AND src.id=$3 AND src.active=true FOR UPDATE OF src`,[studentId,parsed.data.courseId,parsed.data.fromOfferingId]);
      if(!selected.rowCount) throw fail(409,'That class is no longer in your schedule. Refresh and choose again.');
      const current=selected.rows[0];
      const target=await client.query(`SELECT id,course_id,faculty_id,meeting_number,weekday,slot,span,capacity FROM class_slot_offerings WHERE id=$1 AND active=true FOR UPDATE`,[parsed.data.toOfferingId]);
      if(!target.rowCount||target.rows[0].course_id!==current.id||target.rows[0].meeting_number!==current.meeting_number) throw fail(409,'Choose an active alternative time for the same weekly class meeting.');
      const option=target.rows[0];
      const conflict=await client.query(`SELECT c.code FROM student_schedule_choices ch JOIN class_slot_offerings existing ON existing.id=ch.offering_id
        JOIN courses c ON c.id=ch.course_id WHERE ch.student_id=$1 AND ch.offering_id<>$2
        AND existing.weekday=$3 AND existing.slot<($4::int + $5::int) AND existing.slot+existing.span>$4::int LIMIT 1`,
      [studentId,current.from_id,option.weekday,option.slot,option.span]);
      if(conflict.rowCount) throw fail(409,`That time conflicts with ${conflict.rows[0].code} in your timetable.`);
      const seat=await client.query('SELECT count(*)::int n FROM student_schedule_choices WHERE offering_id=$1',[option.id]);
      if(seat.rows[0].n>=option.capacity) throw fail(409,`That alternative is full (${option.capacity} students). Choose another time.`);
      const pending=await client.query("SELECT 1 FROM student_slot_swap_requests WHERE student_id=$1 AND from_offering_id=$2 AND status='requested'",[studentId,current.from_id]);
      if(pending.rowCount) throw fail(409,'A swap for this class is already waiting for faculty review.');
      const swap=(await client.query(`INSERT INTO student_slot_swap_requests(student_id,course_id,meeting_number,from_offering_id,to_offering_id,reason)
        VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,[studentId,current.id,current.meeting_number,current.from_id,option.id,parsed.data.reason])).rows[0];
      await client.query('INSERT INTO notifications(user_id,title,body) VALUES($1,$2,$3)',[current.faculty_id,'Class slot swap requested',`${req.session.user.name} requested to move ${current.code} class ${current.meeting_number}.`]);
      return swap;
    });
    res.status(201).json({swap:created});
  } catch(error) {
    if (!error.status) req.log?.error({err:error,studentId:req.session.user.id,courseId:parsed.data.courseId,fromOfferingId:parsed.data.fromOfferingId,toOfferingId:parsed.data.toOfferingId},'class slot swap request failed');
    res.status(error.status||500).json({error:error.status?error.message:'Could not request this class swap.'});
  }
});

scheduleRouter.post('/swaps/:id/decision', requireRole('faculty'), async (req,res,next) => {
  const parsed=z.object({decision:z.enum(['approve','reject']),reason:z.string().trim().max(500).optional()}).safeParse(req.body);
  if(!parsed.success) return res.status(400).json({error:'Choose approve or reject.'});
  try {
    const first=await query('SELECT student_id FROM student_slot_swap_requests WHERE id=$1',[req.params.id]);
    if(!first.rowCount) return res.status(404).json({error:'Swap request not found.'});
    const result=await transaction(async client=>{
      const studentId=first.rows[0].student_id;
      await client.query("SELECT pg_advisory_xact_lock(hashtext('student-schedule:'||$1))",[studentId]);
      const request=await client.query(`SELECT r.*,c.code,c.faculty_id,src.weekday from_weekday,src.slot from_slot,
        dst.weekday to_weekday,dst.slot to_slot,dst.span to_span,dst.capacity,dst.active target_active
        FROM student_slot_swap_requests r JOIN courses c ON c.id=r.course_id
        JOIN class_slot_offerings src ON src.id=r.from_offering_id JOIN class_slot_offerings dst ON dst.id=r.to_offering_id
        WHERE r.id=$1 FOR UPDATE OF r`,[req.params.id]);
      if(!request.rowCount||request.rows[0].faculty_id!==req.session.user.id) throw fail(404,'Swap request not found for your courses.');
      const swap=request.rows[0];
      if(swap.status!=='requested') throw fail(409,'This swap request has already been decided.');
      if(parsed.data.decision==='approve'){
        const target=await client.query('SELECT active,capacity FROM class_slot_offerings WHERE id=$1 FOR UPDATE',[swap.to_offering_id]);
        if(!target.rowCount||!target.rows[0].active) throw fail(409,'The requested class time was withdrawn. Ask the student to select another option.');
        const current=await client.query('SELECT 1 FROM student_schedule_choices WHERE student_id=$1 AND course_id=$2 AND offering_id=$3',[studentId,swap.course_id,swap.from_offering_id]);
        if(!current.rowCount) throw fail(409,'The student schedule changed while this request was pending. Ask them to submit a new request.');
        const clash=await client.query(`SELECT c.code FROM student_schedule_choices ch JOIN class_slot_offerings o ON o.id=ch.offering_id
          JOIN courses c ON c.id=ch.course_id WHERE ch.student_id=$1 AND ch.offering_id<>$2 AND o.weekday=$3
            AND o.slot<($4::int + $5::int) AND o.slot+o.span>$4::int LIMIT 1`,[studentId,swap.from_offering_id,swap.to_weekday,swap.to_slot,swap.to_span]);
        if(clash.rowCount) throw fail(409,`Cannot approve: this time now conflicts with ${clash.rows[0].code}.`);
        const seat=await client.query('SELECT count(*)::int n FROM student_schedule_choices WHERE offering_id=$1',[swap.to_offering_id]);
        if(seat.rows[0].n>=target.rows[0].capacity) throw fail(409,'Cannot approve: the alternative slot has filled up.');
        await client.query('DELETE FROM student_schedule_choices WHERE student_id=$1 AND course_id=$2 AND offering_id=$3',[studentId,swap.course_id,swap.from_offering_id]);
        await client.query('INSERT INTO student_schedule_choices(student_id,course_id,offering_id) VALUES($1,$2,$3)',[studentId,swap.course_id,swap.to_offering_id]);
      }
      const status=parsed.data.decision==='approve'?'approved':'rejected';
      const updated=(await client.query(`UPDATE student_slot_swap_requests SET status=$1,decided_by=$2,decision_reason=$3,decided_at=now()
        WHERE id=$4 RETURNING *`,[status,req.session.user.id,parsed.data.reason||'',req.params.id])).rows[0];
      await client.query('INSERT INTO notifications(user_id,title,body) VALUES($1,$2,$3)',[studentId,`Class slot swap ${status}`,parsed.data.reason||`Your requested class time was ${status}.`]);
      return updated;
    });
    res.json({swap:result});
  } catch(error) { res.status(error.status||500).json({error:error.status?error.message:'Could not process this class swap.'}); }
});

scheduleRouter.get('/weekly-attendance', requireRole('student'), async (req,res,next) => {
  try {
    const result=await query(`SELECT to_char(date_trunc('week',now() AT TIME ZONE 'Asia/Kolkata')::date,'YYYY-MM-DD') AS week_start,
      c.id course_id,c.code,c.name,c.credits AS required_classes,COALESCE(a.attended_classes,0)::int attended_classes
      FROM student_enrollments e JOIN courses c ON c.id=e.course_id LEFT JOIN weekly_course_attendance a
        ON a.student_id=e.student_id AND a.course_id=e.course_id AND a.week_start=date_trunc('week',now() AT TIME ZONE 'Asia/Kolkata')::date
      WHERE e.student_id=$1 ORDER BY c.code`,[req.session.user.id]);
    const courses=result.rows,total={required:0,attended:0};
    for(const course of courses){total.required+=Number(course.required_classes);total.attended+=course.attended_classes}
    res.json({weekStart:result.rows[0]?.week_start||null,courses,total});
  } catch(error) { next(error); }
});

scheduleRouter.get('/weekly-attendance/roster/:courseId', requireRole('faculty'), async (req,res,next) => {
  try {
    const result=await query(`SELECT u.id student_id,u.name,u.email,c.id course_id,c.code,c.credits required_classes,
      COALESCE(a.attended_classes,0)::int attended_classes
      FROM courses c JOIN student_enrollments e ON e.course_id=c.id JOIN users u ON u.id=e.student_id
      LEFT JOIN weekly_course_attendance a ON a.student_id=e.student_id AND a.course_id=e.course_id
        AND a.week_start=date_trunc('week',now() AT TIME ZONE 'Asia/Kolkata')::date
      WHERE c.id=$1 AND c.faculty_id=$2 ORDER BY u.name`,[req.params.courseId,req.session.user.id]);
    if(!result.rowCount){const own=await query('SELECT 1 FROM courses WHERE id=$1 AND faculty_id=$2',[req.params.courseId,req.session.user.id]);if(!own.rowCount)return res.status(403).json({error:'You can only take attendance for your courses.'})}
    res.json({students:result.rows});
  } catch(error) { next(error); }
});

scheduleRouter.put('/weekly-attendance/:courseId', requireRole('faculty'), async (req,res,next) => {
  const parsed=z.object({studentId:z.string().uuid(),attendedClasses:z.number().int().min(0).max(12)}).safeParse(req.body);
  if(!parsed.success) return res.status(400).json({error:'Enter a valid weekly class attendance count.'});
  try {
    const course=await query('SELECT credits FROM courses WHERE id=$1 AND faculty_id=$2',[req.params.courseId,req.session.user.id]);
    if(!course.rowCount) return res.status(403).json({error:'You can only take attendance for your courses.'});
    if(parsed.data.attendedClasses>course.rows[0].credits) return res.status(400).json({error:`Attended classes cannot exceed the weekly requirement of ${course.rows[0].credits}.`});
    const saved=await query(`INSERT INTO weekly_course_attendance(student_id,course_id,week_start,attended_classes,updated_by)
      SELECT $1,$2,date_trunc('week',now() AT TIME ZONE 'Asia/Kolkata')::date,$3,$4
      WHERE EXISTS(SELECT 1 FROM student_enrollments WHERE student_id=$1 AND course_id=$2)
      ON CONFLICT(student_id,course_id,week_start) DO UPDATE SET attended_classes=EXCLUDED.attended_classes,updated_by=EXCLUDED.updated_by,updated_at=now()
      RETURNING attended_classes`,[parsed.data.studentId,req.params.courseId,parsed.data.attendedClasses,req.session.user.id]);
    if(!saved.rowCount) return res.status(404).json({error:'Student is not enrolled in this course.'});
    res.json({ok:true,attendedClasses:saved.rows[0].attended_classes});
  } catch(error) { next(error); }
});
