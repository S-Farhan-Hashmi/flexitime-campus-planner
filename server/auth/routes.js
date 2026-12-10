import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import argon2 from 'argon2';
import { z } from 'zod';
import { query } from '../db.js';
import { requireAuth, requireCsrf } from './middleware.js';

export const authRouter = Router();
const loginSchema = z.object({ email: z.string().email().max(254), password: z.string().min(1).max(200) });
const loginLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: 'draft-7', legacyHeaders: false,
  keyGenerator: req => `${ipKeyGenerator(req.ip)}:${String(req.body?.email || '').toLowerCase().slice(0, 254)}`,
  message: { error: 'Too many sign-in attempts. Try again in 15 minutes.' } });

authRouter.get('/csrf', (req, res) => {
  req.session.csrfToken ||= randomBytes(32).toString('hex');
  res.json({ csrfToken: req.session.csrfToken });
});

authRouter.post('/login', requireCsrf, loginLimit, async (req, res, next) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Enter a valid email and password.' });
    const email = parsed.data.email.trim().toLowerCase();
    const result = await query('SELECT id, role, email, name, password_hash, active FROM users WHERE email = $1', [email]);
    const user = result.rows[0];
    const hash = user?.password_hash || '$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
    const valid = await argon2.verify(hash, parsed.data.password).catch(() => false);
    if (!user || !user.active || !valid) return res.status(401).json({ error: 'Invalid email or password.' });
    await new Promise((resolve, reject) => req.session.regenerate(error => error ? reject(error) : resolve()));
    req.session.user = { id: user.id, role: user.role, email: user.email, name: user.name };
    req.session.createdAt = Date.now();
    req.session.csrfToken = randomBytes(32).toString('hex');
    await query('UPDATE users SET last_login = now() WHERE id = $1', [user.id]);
    res.json({ user: req.session.user, csrfToken: req.session.csrfToken });
  } catch (error) { next(error); }
});

authRouter.post('/logout', requireCsrf, async (req, res, next) => {
  req.session.destroy(error => error ? next(error) : res.clearCookie('flexitime.sid').json({ ok: true }));
});

authRouter.get('/me', (req, res) => {
  res.json({ user: req.session?.user || null, csrfToken: req.session?.csrfToken || null });
});

authRouter.post('/demo-login', requireCsrf, async (req, res, next) => {
  try {
    if (process.env.DEMO_MODE !== 'true') return res.status(404).json({ error: 'Not found.' });
    const parsed = z.object({ role: z.enum(['student', 'faculty', 'coordinator']) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Choose a valid demo role.' });
    const configuredEmail = `demo.${parsed.data.role}@flexitime.demo`;
    const found = await query('SELECT id, role, email, name FROM users WHERE email = $1 AND active = true', [configuredEmail]);
    if (!found.rowCount) return res.status(503).json({ error: 'Demo accounts are not seeded.' });
    await new Promise((resolve, reject) => req.session.regenerate(error => error ? reject(error) : resolve()));
    req.session.user = found.rows[0];
    req.session.createdAt = Date.now();
    req.session.csrfToken = randomBytes(32).toString('hex');
    res.json({ user: req.session.user, csrfToken: req.session.csrfToken });
  } catch (error) { next(error); }
});

authRouter.post('/password', requireAuth, requireCsrf, async (req, res, next) => {
  try {
    const parsed = z.object({ currentPassword: z.string().min(1).max(200), newPassword: z.string().min(12).max(200) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'New password must be at least 12 characters.' });
    const result = await query('SELECT password_hash FROM users WHERE id=$1', [req.session.user.id]);
    const valid = await argon2.verify(result.rows[0].password_hash, parsed.data.currentPassword).catch(() => false);
    if (!valid) return res.status(400).json({ error: 'Current password is incorrect.' });
    const passwordHash = await argon2.hash(parsed.data.newPassword, { type: argon2.argon2id });
    await query('UPDATE users SET password_hash=$1, force_password_change=false WHERE id=$2', [passwordHash,req.session.user.id]);
    res.json({ ok: true });
  } catch (error) { next(error); }
});
