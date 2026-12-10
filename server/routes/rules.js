import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { requireAuth, requireRole, requireReady } from '../auth/middleware.js';

export const rulesRouter = Router();
rulesRouter.use(requireAuth,requireReady);
rulesRouter.get('/', async (_req, res, next) => { try { const result = await query('SELECT max_major_per_day AS "maxMajorPerDay", min_free_periods AS "minFreePeriods", swap_window_hours AS "swapWindowHours", monthly_swap_quota AS "monthlySwapQuota", min_attendance AS "minAttendance", capacity_buffer AS "capacityBuffer", max_consecutive AS "maxConsecutive" FROM rules WHERE id=true'); res.json({ rules: result.rows[0] }); } catch (error) { next(error); } });
const updateSchema = z.object({ maxMajorPerDay:z.number().int().min(1).max(5).optional(), minFreePeriods:z.number().int().min(0).max(14).optional(), swapWindowHours:z.number().int().min(0).max(168).optional(), monthlySwapQuota:z.number().int().min(0).max(20).optional(), minAttendance:z.number().min(0).max(100).optional(), capacityBuffer:z.number().int().min(0).max(50).optional(), maxConsecutive:z.number().int().min(1).max(8).optional() }).strict();
rulesRouter.patch('/', requireRole('coordinator'), async (req, res, next) => {
  try {
    const parsed = updateSchema.safeParse(req.body);
    if (!parsed.success || !Object.keys(parsed.data || {}).length) return res.status(400).json({ error: 'Invalid rule changes.' });
    const columns = { maxMajorPerDay:'max_major_per_day',minFreePeriods:'min_free_periods',swapWindowHours:'swap_window_hours',monthlySwapQuota:'monthly_swap_quota',minAttendance:'min_attendance',capacityBuffer:'capacity_buffer',maxConsecutive:'max_consecutive' };
    const updates = Object.entries(parsed.data);
    const sets = updates.map(([key], i) => `${columns[key]}=$${i+1}`);
    sets.push(`updated_by=$${updates.length+1}`, 'updated_at=now()');
    await query(`UPDATE rules SET ${sets.join(',')} WHERE id=true`, [...updates.map(([,value]) => value),req.session.user.id]);
    const result = await query('SELECT max_major_per_day AS "maxMajorPerDay", min_free_periods AS "minFreePeriods", swap_window_hours AS "swapWindowHours", monthly_swap_quota AS "monthlySwapQuota", min_attendance AS "minAttendance", capacity_buffer AS "capacityBuffer", max_consecutive AS "maxConsecutive" FROM rules WHERE id=true');
    await query('INSERT INTO audit_log(actor_id,action,entity,details) VALUES($1,$2,$3,$4)', [req.session.user.id,'rules.updated','rules',JSON.stringify(parsed.data)]);
    res.json({ rules: result.rows[0] });
  } catch (error) { next(error); }
});
