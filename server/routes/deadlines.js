import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { requireAuth, requireRole } from '../auth/middleware.js';

export const deadlinesRouter = Router();
deadlinesRouter.use(requireAuth);
const bodySchema = z.object({ courseId: z.string().uuid(), batch: z.string().trim().min(1).max(40), title: z.string().trim().min(1).max(180), type: z.string().trim().min(1).max(40), weight: z.enum(['major','minor']), dueAt: z.string().datetime() });

deadlinesRouter.get('/', async (req, res, next) => {
  try {
    if (req.session.user.role === 'coordinator') {
      const rows = await query('SELECT d.* FROM deadlines d ORDER BY d.due_at');
      return res.json({ deadlines: rows.rows });
    }
    if (req.session.user.role === 'faculty') {
      const rows = await query('SELECT d.* FROM deadlines d JOIN courses c ON c.id=d.course_id WHERE c.faculty_id=$1 ORDER BY d.due_at', [req.session.user.id]);
      return res.json({ deadlines: rows.rows });
    }
    const profile = await query('SELECT batch FROM student_profiles WHERE user_id=$1', [req.session.user.id]);
    if (!profile.rowCount) return res.status(403).json({ error: 'Student profile is missing.' });
    const rows = await query('SELECT d.* FROM deadlines d WHERE d.batch=$1 ORDER BY d.due_at', [profile.rows[0].batch]);
    res.json({ deadlines: rows.rows });
  } catch (error) { next(error); }
});

deadlinesRouter.post('/', requireRole('faculty'), async (req, res, next) => {
  try {
    const data = bodySchema.safeParse(req.body);
    if (!data.success) return res.status(400).json({ error: 'Invalid deadline details.', details: data.error.flatten() });
    const owns = await query('SELECT 1 FROM courses WHERE id=$1 AND faculty_id=$2', [data.data.courseId, req.session.user.id]);
    if (!owns.rowCount) return res.status(403).json({ error: 'You can only add deadlines for your courses.' });
    const result = await query('INSERT INTO deadlines(course_id,batch,title,type,weight,due_at,created_by) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *', [data.data.courseId,data.data.batch,data.data.title,data.data.type,data.data.weight,data.data.dueAt,req.session.user.id]);
    res.status(201).json({ deadline: result.rows[0] });
  } catch (error) { next(error); }
});

deadlinesRouter.patch('/:id', requireRole('faculty'), async (req, res, next) => {
  try {
    const id = z.string().uuid().safeParse(req.params.id);
    const data = bodySchema.partial().safeParse(req.body);
    if (!id.success || !data.success || !Object.keys(data.data).length) return res.status(400).json({ error: 'Invalid deadline update.' });
    const existing = await query('SELECT d.id FROM deadlines d JOIN courses c ON c.id=d.course_id WHERE d.id=$1 AND c.faculty_id=$2', [id.data,req.session.user.id]);
    if (!existing.rowCount) return res.status(404).json({ error: 'Deadline not found for your courses.' });
    const fields = { courseId:'course_id', batch:'batch', title:'title', type:'type', weight:'weight', dueAt:'due_at' };
    const sets = Object.entries(data.data).map(([key], i) => `${fields[key]}=$${i+1}`);
    const values = Object.values(data.data);
    values.push(id.data);
    const result = await query(`UPDATE deadlines SET ${sets.join(',')} WHERE id=$${values.length} RETURNING *`, values);
    res.json({ deadline: result.rows[0] });
  } catch (error) { next(error); }
});

deadlinesRouter.delete('/:id', requireRole('faculty'), async (req, res, next) => {
  try {
    const id = z.string().uuid().safeParse(req.params.id);
    if (!id.success) return res.status(400).json({ error: 'Invalid deadline id.' });
    const result = await query('DELETE FROM deadlines d USING courses c WHERE d.course_id=c.id AND d.id=$1 AND c.faculty_id=$2 RETURNING d.id', [id.data,req.session.user.id]);
    if (!result.rowCount) return res.status(404).json({ error: 'Deadline not found for your courses.' });
    res.json({ ok: true });
  } catch (error) { next(error); }
});
