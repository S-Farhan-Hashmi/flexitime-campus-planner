const root = document.querySelector('#app');
let csrf = '';
let currentUser = null;
let route = 'overview';
let previewMode = false;
const roles = { student: 'Student', faculty: 'Faculty', coordinator: 'Coordinator' };

async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (!['GET', 'HEAD'].includes(options.method || 'GET')) headers['X-CSRF-Token'] = csrf;
  const response = await fetch(`/api${path}`, { credentials: 'same-origin', ...options, headers });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || 'Request failed.');
  if (body.csrfToken) csrf = body.csrfToken;
  return body;
}

const todayParts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
function localToday() { const get = type => todayParts.find(p => p.type === type).value; return new Date(`${get('year')}-${get('month')}-${get('day')}T12:00:00+05:30`); }
function weekDays() { const now = localToday(); const offset = (now.getDay() + 6) % 7; const mon = new Date(now); mon.setDate(now.getDate() - offset); return Array.from({length: 6}, (_, i) => { const d = new Date(mon); d.setDate(mon.getDate() + i); return d; }); }
function dateKey(date) { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(date); }
function dateLabel(date) { return new Intl.DateTimeFormat('en', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long' }).format(date); }
function esc(value) { const node = document.createElement('span'); node.textContent = value ?? ''; return node.innerHTML; }
function toast(message) { const node = document.querySelector('#toast'); node.textContent = message; node.classList.add('show'); setTimeout(() => node.classList.remove('show'), 2600); }

function loginView(message = '') {
  root.innerHTML = `<section class="login"><div class="login-info"><div class="brand"><span class="brand-mark">F</span>FlexiTime</div><h1>A clearer week for students and faculty.</h1><p>See class time and deadlines together. Use the weekly view to spot workload pressure early and coordinate around it.</p><div class="stats"><div class="stat"><b>86.4%</b><span>report stress when work clusters</span></div><div class="stat"><b>79.1%</b><span>say workload feels uneven</span></div><div class="stat"><b>83.6%</b><span>want some flexibility</span></div></div></div><section class="panel"><h2>Sign in to FlexiTime</h2><p class="subtle">Use your campus account to open your workspace.</p><div class="error" id="auth-error">${esc(message)}</div><form id="login-form"><div class="field"><label for="email">Email</label><input id="email" name="email" type="email" autocomplete="username" required></div><div class="field"><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required></div><button class="btn primary full" type="submit">Sign in</button></form><div class="divider">DEMO ACCOUNTS</div><div class="demo">${Object.entries(roles).map(([role, label]) => `<button class="btn" data-demo="${role}">${label}</button>`).join('')}</div><p class="foot">Demo access is available when enabled by the deployment.</p></section></section>`;
  document.querySelector('#login-form').addEventListener('submit', login);
  document.querySelectorAll('[data-demo]').forEach(button => button.addEventListener('click', () => demoLogin(button.dataset.demo)));
}

async function getCsrf() { const response = await fetch('/api/auth/csrf', { credentials: 'same-origin' }); const data = await response.json(); csrf = data.csrfToken; }
async function login(event) { event.preventDefault(); const form = new FormData(event.currentTarget); try { await getCsrf(); const data = await api('/auth/login', { method:'POST', body:JSON.stringify({ email:form.get('email'), password:form.get('password') }) }); currentUser = data.user; await renderApp(); } catch (error) { loginView(error.message); } }
async function demoLogin(role) { try { await getCsrf(); const data = await api('/auth/demo-login', { method:'POST', body:JSON.stringify({role}) }); currentUser = data.user; await renderApp(); } catch (error) { if (!['localhost','127.0.0.1'].includes(location.hostname)) return loginView(error.message); previewMode = true; currentUser = {id:`preview-${role}`,role,email:`demo.${role}@flexitime.demo`,name:{student:'Demo Student',faculty:'Demo Faculty',coordinator:'Demo Coordinator'}[role]}; toast('Local preview · demo data only'); await renderApp(); } }
async function logout() { try { await api('/auth/logout', { method:'POST', body:'{}' }); } catch {} currentUser = null; csrf = ''; loginView(); }

function layout(content, sectionTitle) {
  const pages = currentUser.role === 'student' ? [['overview','Overview'],['deadlines','Deadlines'],['planner','Weekly planner']] : currentUser.role === 'faculty' ? [['overview','Overview'],['deadlines','Deadlines']] : [['overview','Overview'],['rules','Scheduling rules']];
  root.innerHTML = `<div class="shell"><aside class="side"><div class="brand"><span class="brand-mark">F</span>FlexiTime</div><div class="section-label">${esc(roles[currentUser.role])} WORKSPACE</div><nav class="nav">${pages.map(([key,label])=>`<button class="${route===key?'active':''}" data-route="${key}">${label}</button>`).join('')}</nav><div class="side-bottom">CSE-F · Semester 4<br>RV College of Engineering</div></aside><section class="main"><header class="top"><div class="crumb">${esc(sectionTitle)}</div><div class="user"><span>${esc(currentUser.name)} · ${esc(roles[currentUser.role])}</span><button class="btn" id="logout">Sign out</button></div></header><div class="content">${content}</div><nav class="mobile-nav">${pages.map(([key,label])=>`<button class="${route===key?'active':''}" data-route="${key}">${label}</button>`).join('')}<button id="logout-mobile">Sign out</button></nav></section></div>`;
  document.querySelectorAll('[data-route]').forEach(button => button.addEventListener('click', () => { route=button.dataset.route; renderApp(); }));
  document.querySelector('#logout').addEventListener('click', logout);
  document.querySelector('#logout-mobile').addEventListener('click', logout);
}

function dateForApi(value) { const date = new Date(value); if (Number.isNaN(date.getTime())) return null; return dateKey(date); }
function overviewView(deadlines, rules) {
  const days = weekDays();
  const workload = days.map(day => deadlines.filter(item => dateForApi(item.due_at) === dateKey(day)));
  const scores = workload.map((items, i) => Math.min(100, items.reduce((n,item)=>n+(item.weight==='major'?23:8),0) + (i===3?35:8)));
  const dayCards = days.map((day,i)=>`<article class="day ${scores[i]>=75?'over':scores[i]>=45?'busy':'ok'}"><strong>${new Intl.DateTimeFormat('en',{timeZone:'Asia/Kolkata',weekday:'short'}).format(day)} · ${new Intl.DateTimeFormat('en',{timeZone:'Asia/Kolkata',day:'numeric'}).format(day)}</strong><div class="score">${scores[i]} / 100</div><ul>${workload[i].slice(0,3).map(d=>`<li>${esc(d.title)}</li>`).join('')||'<li>No due work</li>'}</ul></article>`).join('');
  const urgency = deadlines.slice(0,4).map(item=>`<div class="row"><div><b>${esc(item.title)}</b><small>${esc(item.type)} · ${new Intl.DateTimeFormat('en',{timeZone:'Asia/Kolkata',weekday:'short',day:'numeric',month:'short'}).format(new Date(item.due_at))}</small></div><span class="badge ${item.weight==='major'?'major':'minor'}">${esc(item.weight)}</span></div>`).join('') || '<p class="empty">No deadlines in the list yet.</p>';
  return `<div class="head"><div><h1>Good ${new Intl.DateTimeFormat('en',{timeZone:'Asia/Kolkata',hour:'numeric',hour12:false}).format(new Date())<12?'morning':'afternoon'}, ${esc(currentUser.name.split(' ')[0])}</h1><p>Classes and due work for this week.</p></div><span class="date-line">${dateLabel(localToday())}</span></div><div class="grid"><section class="card"><h2>Weekly workload</h2><div class="week">${dayCards}</div><div class="notice">Scheduling rule: no more than ${rules?.maxMajorPerDay ?? 1} major deadline${(rules?.maxMajorPerDay ?? 1)===1?'':'s'} per day.</div></section><section class="card"><h2>Upcoming deadlines</h2>${urgency}</section><section class="card"><h2>Workspace</h2><p>${currentUser.role==='student'?'Your personal schedule and course deadlines are shown here.':currentUser.role==='faculty'?'Review deadlines for courses assigned to your account.':'Scheduling policy applies to the whole department.'}</p><div class="row"><span>Week begins</span><b>${dateKey(weekDays()[0])}</b></div><div class="row"><span>Time zone</span><b>Asia/Kolkata</b></div></section><section class="card"><h2>Access</h2><div class="row"><span>Role</span><span class="badge todo">${esc(roles[currentUser.role])}</span></div><div class="row"><span>Signed in as</span><b>${esc(currentUser.email)}</b></div></section></div>`;
}

async function renderApp() {
  try {
    const localDeadlines = () => { const days = weekDays(); return [days[1],days[3],days[3],days[3]].map((date,i)=>({id:`preview-${i}`,title:['Networks quiz','Algorithm problem set','Database lab record','Operating systems assessment'][i],type:['Quiz','Assignment','Lab record','Assessment'][i],weight:i===0?'minor':'major',due_at:`${dateKey(date)}T11:00:00+05:30`})); };
    const data = previewMode ? {deadlines:localDeadlines()} : await api('/deadlines');
    let rules = {};
    try { rules = previewMode ? {maxMajorPerDay:1,swapWindowHours:24,monthlySwapQuota:3,minAttendance:75} : (await api('/rules')).rules; } catch {}
    if (route === 'deadlines') {
      const rows = data.deadlines.map(item=>`<div class="row"><div><b>${esc(item.title)}</b><small>${esc(item.type)} · ${new Date(item.due_at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'})}</small></div><span class="badge ${item.weight==='major'?'major':'minor'}">${esc(item.weight)}</span></div>`).join('') || '<p class="empty">No deadlines yet.</p>';
      layout(`<div class="head"><div><h1>Deadlines</h1><p>Deadlines visible to your account.</p></div></div><section class="card">${rows}</section>`, 'Deadlines');
    } else if (route === 'rules' && currentUser.role === 'coordinator') {
      const items = [['maxMajorPerDay','Major deadlines per day'],['swapWindowHours','Swap request window (hours)'],['monthlySwapQuota','Monthly swap quota'],['minAttendance','Minimum attendance (%)']];
      layout(`<div class="head"><div><h1>Scheduling rules</h1><p>Current department policy values.</p></div></div><section class="card"><div class="rules">${items.map(([key,label])=>`<div class="rule"><span>${label}</span><b>${Number(rules[key] ?? 0)}</b></div>`).join('')}</div><p>Changes to policy require an authenticated coordinator action.</p></section>`, 'Scheduling rules');
    } else layout(overviewView(data.deadlines, rules), 'Overview');
  } catch (error) {
    if (!currentUser) return loginView(error.message.includes('fetch') ? 'Service is starting. Refresh in a moment.' : error.message);
    layout(`<div class="head"><div><h1>Could not load this view</h1><p>${esc(error.message)}</p></div><button class="btn" id="retry">Retry</button></div>`, 'Service status');
    document.querySelector('#retry').addEventListener('click', renderApp);
  }
}

async function start() {
  try { const data = await api('/auth/me'); currentUser = data.user; csrf = data.csrfToken || ''; }
  catch { currentUser = null; }
  if (currentUser) await renderApp(); else loginView();
}
start();
