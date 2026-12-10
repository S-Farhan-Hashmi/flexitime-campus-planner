export function validateLoginInput(value) {
  if (!value || typeof value.email !== 'string' || typeof value.password !== 'string') return null;
  const email=value.email.trim().toLowerCase();
  if (email.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || value.password.length<1 || value.password.length>200) return null;
  return {email,password:value.password};
}

export function isStrongPassword(value) {
  return typeof value==='string' && value.length>=12 && value.length<=200 && /[a-z]/.test(value) && /[A-Z]/.test(value) && /\d/.test(value);
}
