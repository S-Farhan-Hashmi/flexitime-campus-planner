import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db.js';
import { requireAuth,requireReady,requireRole } from '../auth/middleware.js';
import { evaluateSwapTarget } from '../rules/index.js';

export const swapDecisionRouter=Router();
swapDecisionRouter.post('/:id/decision',requireAuth,requireReady,requireRole('faculty'),async(req,res,next)=>{
  const p=z.object({decision:z.enum(['approve','reject']),reason:z.string().trim().max(500).optional()}).safeParse(req.body);
  if(!p.success)return res.status(400).json({error:'Choose approve or reject.'});
  const c=await pool.connect();
  try{
    await c.query('BEGIN');
    const found=await c.query(`SELECT s.*,COALESCE(so.weekday,t.weekday)::int old_weekday,
      COALESCE(so.slot,t.slot)::int old_slot,t.span,c.faculty_id
      FROM swap_requests s JOIN timetable_entries t ON t.id=s.from_entry
      JOIN courses c ON c.id=s.course_id
      LEFT JOIN schedule_overrides so ON so.student_id=s.student_id AND so.timetable_entry_id=t.id
      WHERE s.id=$1 FOR UPDATE OF s`,[req.params.id]);
    if(!found.rowCount||found.rows[0].faculty_id!==req.session.user.id){await c.query('ROLLBACK');return res.status(404).json({error:'Request not found for your courses.'})}
    const s=found.rows[0];
    if(s.status!=='requested'){await c.query('ROLLBACK');return res.status(409).json({error:'This request has already been decided.'})}
    await c.query("SELECT pg_advisory_xact_lock(hashtext('student-swap:'||$1))",[s.student_id]);
    if(p.data.decision==='approve'){
      const rules=(await c.query('SELECT max_consecutive,swap_window_hours,monthly_swap_quota,min_attendance FROM rules WHERE id=true')).rows[0];
      const start=(await c.query("SELECT ((date_trunc('week',now() AT TIME ZONE 'Asia/Kolkata')+$1*interval '1 day'+($2+8)*interval '1 hour') AT TIME ZONE 'Asia/Kolkata' starts_at",[s.old_weekday,s.old_slot])).rows[0].starts_at;
      if((new Date(start)-Date.now())/3600000<rules.swap_window_hours){await c.query('ROLLBACK');return res.status(409).json({error:`Cannot approve: the ${rules.swap_window_hours}-hour request window has passed.`})}
      const quota=await c.query("SELECT count(*)::int n FROM swap_requests WHERE student_id=$1 AND status IN ('requested','approved') AND date_trunc('month',created_at AT TIME ZONE 'Asia/Kolkata')=date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata')",[s.student_id]);
      if(quota.rows[0].n>rules.monthly_swap_quota){await c.query('ROLLBACK');return res.status(409).json({error:'Cannot approve: the student has reached the monthly swap quota.'})}
      const attendance=await c.query('SELECT held,present FROM attendance_records WHERE student_id=$1 AND course_id=$2',[s.student_id,s.course_id]);
      if(attendance.rowCount&&attendance.rows[0].held>0&&attendance.rows[0].present/attendance.rows[0].held*100<Number(rules.min_attendance)){await c.query('ROLLBACK');return res.status(409).json({error:`Cannot approve: attendance is now below the ${rules.min_attendance}% minimum.`})}
      const classes=await c.query(`SELECT COALESCE(so.weekday,t.weekday)::int weekday,
        COALESCE(so.slot,t.slot)::int slot,t.span::int span
        FROM student_enrollments e JOIN timetable_entries t ON t.course_id=e.course_id AND t.section_id=e.section_id
        LEFT JOIN schedule_overrides so ON so.student_id=e.student_id AND so.timetable_entry_id=t.id
        WHERE e.student_id=$1 AND t.id<>$2`,[s.student_id,s.from_entry]);
      const check=evaluateSwapTarget(classes.rows,{weekday:s.to_weekday,slot:s.to_slot,span:s.span,maxConsecutive:rules.max_consecutive});
      if(!check.ok){await c.query('ROLLBACK');return res.status(409).json({error:`Cannot approve: ${check.reason}`})}
      await c.query(`INSERT INTO schedule_overrides(student_id,timetable_entry_id,weekday,slot)
        VALUES($1,$2,$3,$4) ON CONFLICT(student_id,timetable_entry_id)
        DO UPDATE SET weekday=EXCLUDED.weekday,slot=EXCLUDED.slot,updated_at=now()`,[s.student_id,s.from_entry,s.to_weekday,s.to_slot]);
    }
    const status=p.data.decision==='approve'?'approved':'rejected';
    const out=(await c.query('UPDATE swap_requests SET status=$1,decided_by=$2,decision_reason=$3,decided_at=now() WHERE id=$4 RETURNING *',[status,req.session.user.id,p.data.reason||'',s.id])).rows[0];
    await c.query('INSERT INTO notifications(user_id,title,body) VALUES($1,$2,$3)',[s.student_id,`Slot swap ${status}`,p.data.reason||`Your request was ${status}.`]);
    await c.query('COMMIT');res.json({swap:out});
  }catch(e){await c.query('ROLLBACK');next(e)}finally{c.release()}
});
