import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import argon2 from 'argon2';
import { z } from 'zod';
import { pool, query } from '../db.js';
import { requireAuth, requireCsrf } from './middleware.js';
import { isStrongPassword,validateLoginInput } from './policy.js';
import { enrollStudentInCampusSchedule } from '../students/default-enrollment.js';

export const authRouter = Router();
const passwordSchema = z.string().refine(isStrongPassword, 'Use 12+ characters with upper and lower case letters and a number.');
const loginLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Try again in 15 minutes.' } });
const signupLimit = rateLimit({ windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: 'draft-7', legacyHeaders: false, message:{error:'Too many new accounts from this connection. Try again later.'} });

authRouter.get('/csrf', (req, res) => {
  req.session.csrfToken ||= randomBytes(32).toString('hex');
  res.json({ csrfToken: req.session.csrfToken });
});
authRouter.get('/config', (_req,res)=>res.json({demoMode:process.env.DEMO_MODE==='true'}));

authRouter.post('/login', requireCsrf, loginLimit, async (req, res, next) => {
  try {
    const credentials=validateLoginInput(req.body);
    if (!credentials) return res.status(400).json({ error: 'Enter a valid email and password.' });
    const email = credentials.email;
    const result = await query('SELECT id, role, email, name, password_hash, active, force_password_change, failed_login_attempts, locked_until FROM users WHERE email = $1', [email]);
    const user = result.rows[0];
    if (user?.locked_until && new Date(user.locked_until) > new Date()) return res.status(423).json({ error: 'Sign-in is temporarily locked. Try again in 15 minutes.' });
    const hash = user?.password_hash || '$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
    const valid = await argon2.verify(hash, credentials.password).catch(() => false);
    if (!user || !user.active || !valid) {
      if (user) await query(`UPDATE users SET failed_login_attempts=CASE WHEN locked_until IS NOT NULL AND locked_until<=now() THEN 1 ELSE failed_login_attempts+1 END, locked_until=CASE WHEN (CASE WHEN locked_until IS NOT NULL AND locked_until<=now() THEN 1 ELSE failed_login_attempts+1 END)>=5 THEN now()+interval '15 minutes' ELSE NULL END WHERE id=$1`, [user.id]);
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    await query('UPDATE users SET failed_login_attempts=0, locked_until=NULL WHERE id=$1', [user.id]);
    await new Promise((resolve, reject) => req.session.regenerate(error => error ? reject(error) : resolve()));
    req.session.user = { id: user.id, role: user.role, email: user.email, name: user.name, forcePasswordChange:user.force_password_change };
    req.session.createdAt = Date.now();
    req.session.csrfToken = randomBytes(32).toString('hex');
    await query('UPDATE users SET last_login = now() WHERE id = $1', [user.id]);
    res.json({ user: req.session.user, csrfToken: req.session.csrfToken });
  } catch (error) { next(error); }
});

authRouter.post('/signup', signupLimit, requireCsrf, async (req, res, next) => {
  try {
    const parsed = z.object({ name:z.string().trim().min(2).max(100), email:z.string().email().max(254), password:passwordSchema }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Enter a valid name, email and strong password.' });
    const name=parsed.data.name, email=parsed.data.email.trim().toLowerCase();
    const hash=await argon2.hash(parsed.data.password,{type:argon2.argon2id});
    const client=await pool.connect();
    let user;
    try {
      await client.query('BEGIN');
      const made=await client.query("INSERT INTO users(role,email,password_hash,name) VALUES('student',$1,$2,$3) RETURNING id,role,email,name",[email,hash,name]);
      user=made.rows[0];
      const usn=`STU-${user.id.slice(0,12).toUpperCase()}`;
      await enrollStudentInCampusSchedule(client,{userId:user.id,batch:'CSE-F',semester:1,usn});
      await client.query('COMMIT');
    } catch(error) { await client.query('ROLLBACK'); if(error.code==='23505') return res.status(409).json({error:'An account with this email already exists.'}); throw error; }
    finally { client.release(); }
    await new Promise((resolve,reject)=>req.session.regenerate(e=>e?reject(e):resolve()));
    req.session.user=user;req.session.createdAt=Date.now();req.session.csrfToken=randomBytes(32).toString('hex');
    res.status(201).json({user,csrfToken:req.session.csrfToken});
  } catch(error) { next(error); }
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
    const parsed = z.object({ role: z.enum(['student', 'faculty', 'faculty1', 'faculty2', 'faculty3', 'faculty4', 'faculty5', 'faculty6', 'faculty7', 'coordinator']) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Choose a valid demo role.' });
    const role = parsed.data.role === 'faculty' ? 'faculty1' : parsed.data.role;
    const configuredEmail = `demo.${role}@flexitime.demo`;
    const found = await query('SELECT id, role, email, name, force_password_change FROM users WHERE email = $1 AND active = true', [configuredEmail]);
    if (!found.rowCount) return res.status(503).json({ error: 'Demo accounts are not seeded.' });
    await new Promise((resolve, reject) => req.session.regenerate(error => error ? reject(error) : resolve()));
    const {force_password_change,...demoUser}=found.rows[0];
    req.session.user = {...demoUser,forcePasswordChange:force_password_change};
    req.session.createdAt = Date.now();
    req.session.csrfToken = randomBytes(32).toString('hex');
    res.json({ user: req.session.user, csrfToken: req.session.csrfToken });
  } catch (error) { next(error); }
});

authRouter.post('/password', requireAuth, requireCsrf, async (req, res, next) => {
  try {
    const parsed = z.object({ currentPassword: z.string().max(200).default(''), newPassword: passwordSchema }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid password.' });
    const result = await query('SELECT password_hash FROM users WHERE id=$1', [req.session.user.id]);
    if (!req.session.user.forcePasswordChange) {
      const valid = await argon2.verify(result.rows[0].password_hash, parsed.data.currentPassword).catch(() => false);
      if (!valid) return res.status(400).json({ error: 'Current password is incorrect.' });
    }
    const passwordHash = await argon2.hash(parsed.data.newPassword, { type: argon2.argon2id });
    await query('UPDATE users SET password_hash=$1, force_password_change=false WHERE id=$2', [passwordHash,req.session.user.id]);
    req.session.user.forcePasswordChange=false;
    res.json({ ok: true });
  } catch (error) { next(error); }
});
