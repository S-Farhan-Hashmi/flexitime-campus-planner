export function requireAuth(req, res, next) {
  if (!req.session?.user) return res.status(401).json({ error: 'Sign in is required.' });
  if (Date.now() - req.session.createdAt > 12 * 60 * 60 * 1000) {
    return req.session.destroy(() => res.status(401).json({ error: 'Your session expired. Sign in again.' }));
  }
  next();
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.session?.user) return res.status(401).json({ error: 'Sign in is required.' });
    if (!roles.includes(req.session.user.role)) return res.status(403).json({ error: 'You do not have access to this action.' });
    next();
  };
}

export function requireReady(req, res, next) {
  if (req.session?.user?.forcePasswordChange) return res.status(403).json({ error: 'Change your temporary password before continuing.', code: 'PASSWORD_CHANGE_REQUIRED' });
  next();
}

export function requireCsrf(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const token = req.get('x-csrf-token');
  if (!token || token !== req.session?.csrfToken) return res.status(403).json({ error: 'Invalid request token.' });
  next();
}
