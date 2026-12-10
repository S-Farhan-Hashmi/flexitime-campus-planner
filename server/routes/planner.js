import { Router } from 'express';
import { z } from 'zod';
import { pool, query } from '../db.js';
import { requireRole } from '../auth/middleware.js';
export const plannerRouter=Router();
plannerRouter.get('/balance',requireRole('student'),async(req,res,next)=>{try{
  const id=req.session.user.id;
  const [classes,deadlines,tasks,start]=await Promise.all([
    query(`SELECT COALESCE(so.weekday,t.weekday)::int weekday,t.span::int span FROM student_enrollments e JOIN timetable_entries t ON t.course_id=e.course_id AND t.section_id=e.section_id LEFT JOIN schedule_overrides so ON so.student_id=e.student_id AND so.timetable_entry_id=t.id WHERE e.student_id=$1`,[id]),
    query("SELECT weight,to_char(due_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD') AS due_date FROM deadlines WHERE batch=(SELECT batch FROM student_profiles WHERE user_id=$1) AND due_at >= (date_trunc('week',now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata') AND due_at < ((date_trunc('week',now() AT TIME ZONE 'Asia/Kolkata')+interval '6 day') AT TIME ZONE 'Asia/Kolkata')",[id]),
    query('SELECT id,title,weekday::int FROM personal_tasks WHERE student_id=$1 AND weekday IS NOT NULL AND slot IS NULL ORDER BY id',[id]),
    query("SELECT to_char(date_trunc('week',now() AT TIME ZONE 'Asia/Kolkata')::date,'YYYY-MM-DD') monday")
  ]);
  const monday=String(start.rows[0].monday).slice(0,10),dateAt=d=>{const x=new Date(`${monday}T00:00:00Z`);x.setUTCDate(x.getUTCDate()+d);return x.toISOString().slice(0,10)};
  const scores=[0,1,2,3,4,5].map(day=>Math.min(100,5+classes.rows.filter(x=>x.weekday===day).reduce((s,x)=>s+5*x.span,0)+deadlines.rows.filter(x=>x.due_date===dateAt(day)).reduce((s,x)=>s+(x.weight==='major'?23:8),0)+tasks.rows.filter(x=>x.weekday===day).length*5));
  const draft=scores.slice(),moves=[];
  for(const task of tasks.rows){const from=task.weekday;let to=draft.indexOf(Math.min(...draft));if(to!==from&&draft[from]>=draft[to]+5){draft[from]=Math.max(0,draft[from]-5);draft[to]=Math.min(100,draft[to]+5);moves.push({taskId:task.id,title:task.title,from,to})}}
  res.json({weekStart:monday,scores,after:draft,moves});
}catch(e){next(e)}});
plannerRouter.post('/balance',requireRole('student'),async(req,res,next)=>{try{const p=z.object({moves:z.array(z.object({taskId:z.string().uuid(),to:z.number().int().min(0).max(5)})).max(50)}).safeParse(req.body);if(!p.success)return res.status(400).json({error:'Invalid balance proposal.'});const c=await pool.connect();try{await c.query('BEGIN');for(const m of p.data.moves){const r=await c.query('UPDATE personal_tasks SET weekday=$1 WHERE id=$2 AND student_id=$3',[m.to,m.taskId,req.session.user.id]);if(!r.rowCount)throw Object.assign(new Error('A task in this plan is no longer yours.'),{status:403})}await c.query('COMMIT');res.json({ok:true})}catch(e){await c.query('ROLLBACK');if(e.status)return res.status(e.status).json({error:e.message});throw e}finally{c.release()}}catch(e){next(e)}});
