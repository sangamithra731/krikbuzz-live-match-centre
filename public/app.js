let token = localStorage.getItem('token') || '';
let user = JSON.parse(localStorage.getItem('user') || 'null');
let lastSeq = Number(localStorage.getItem('lastSeq') || 0);
let ws;
let currentState = { innings: 1, over: 0, ball: 0, score: 0, wickets: 0, target: 0 };
let recentBalls = [];
let predictedKey = null;
let currentView = 'live';
let autoscroll = true;
let wormData = [];

const $ = (id) => document.getElementById(id);
const MATCH_ID = 'demo';

const VIEW_TITLES = {
  live: 'Live Match',
  feed: 'Ball by Ball',
  predict: 'Predict',
  leaderboard: 'Leaderboard',
  chat: 'Fan Chat',
  ask: 'Ask the Match',
  profile: 'Profile',
  admin: 'Admin'
};

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

/* ---------------- ROUTER ---------------- */
function setView(view) {
  if (!VIEW_TITLES[view]) view = 'live';
  currentView = view;
  document.querySelectorAll('.view').forEach(v => {
    v.style.display = v.id === `view-${view}` ? '' : 'none';
  });
  document.querySelectorAll('.nav-item').forEach(a => {
    a.classList.toggle('active', a.dataset.view === view);
  });
  $('page-title').textContent = VIEW_TITLES[view];
  if (view === 'leaderboard') loadLeaderboard();
  if (view === 'profile') loadProfile();
  if (view === 'feed') {
    const feed = $('feed');
    if (autoscroll) feed.scrollTop = 0;
  }
  closeSidebar();
}

function handleHash() {
  const hash = location.hash.replace(/^#\/?/, '') || 'live';
  setView(hash);
}

window.addEventListener('hashchange', handleHash);

function closeSidebar() {
  $('sidebar').classList.remove('open');
  $('sidebar-overlay').classList.remove('show');
}

/* ---------------- AUTH ---------------- */
function updateAuthBar() {
  const bar = $('auth-bar');
  const side = $('sidebar-user');
  const adminNav = $('nav-admin');
  if (user) {
    const initial = (user.name || 'U').trim().charAt(0).toUpperCase();
    bar.innerHTML = `
      <div class="user-pill">
        <span class="avatar">${escapeHtml(initial)}</span>
        <span class="u-name">${escapeHtml(user.name)}</span>
        <button id="btn-logout" style="padding:6px 12px;font-size:0.76rem">Logout</button>
      </div>`;
    side.innerHTML = `
      <span class="u-name">${escapeHtml(user.name)}</span>
      <div style="font-size:0.74rem;color:var(--dim);margin-bottom:8px">${escapeHtml(user.email || '')}</div>
      <button id="side-logout">Logout</button>`;
    $('btn-logout').onclick = logout;
    $('side-logout').onclick = logout;
    adminNav.style.display = user.role === 'admin' ? '' : 'none';
  } else {
    bar.innerHTML = `
      <a href="/login"><button>Login</button></a>
      <a href="/login?mode=signup"><button>Sign Up</button></a>`;
    side.innerHTML = `
      <p style="font-size:0.8rem;color:var(--dim);margin:0 0 8px">Sign in to predict, chat and ask.</p>
      <a href="/login"><button style="width:100%">Login / Sign Up</button></a>`;
    adminNav.style.display = 'none';
  }
  const hint = $('predict-hint');
  if (hint) hint.textContent = user
    ? `Predict runs for over ${currentState.over} (innings ${currentState.innings}).`
    : 'Login to predict the next over\'s runs.';
}

function logout() {
  localStorage.removeItem('token');
  localStorage.removeItem('user');
  token = ''; user = null;
  updateAuthBar();
  setView('live');
}

/* ---------------- SCORE ---------------- */
function renderScore() {
  $('score').textContent = `${currentState.score}/${currentState.wickets}`;
  $('overs').textContent = `${currentState.over}.${currentState.ball} ov`;
  $('mh-innings').textContent = `Innings ${currentState.innings}`;
  const balls = currentState.over * 6 + currentState.ball;
  const crr = balls > 0 ? (currentState.score / (balls / 6)).toFixed(2) : '0.00';
  $('mh-crr').textContent = `CRR ${crr}`;
  const t = $('target');
  if (currentState.target > 0) {
    t.style.display = '';
    t.textContent = `Target ${currentState.target}`;
    const ballsLeft = (20 - currentState.over) * 6 - currentState.ball;
    const need = currentState.target - currentState.score;
    const rrr = ballsLeft > 0 ? (need / (ballsLeft / 6)).toFixed(2) : '—';
    $('mh-rrr').style.display = '';
    $('mh-rrr').textContent = `RRR ${rrr}`;
  } else {
    t.style.display = 'none';
    $('mh-rrr').style.display = 'none';
  }
  // predict context
  const pc = $('predict-context');
  if (pc) {
    pc.textContent = `Next over: ${currentState.over}.1 — innings ${currentState.innings}, ${currentState.score}/${currentState.wickets}`;
  }
}

function applyState(state) {
  currentState = { ...currentState, ...state };
  renderScore();
  const key = `${currentState.innings}-${currentState.over}`;
  if (key !== predictedKey) {
    document.querySelectorAll('#prediction-buttons button').forEach(b => b.disabled = false);
  }
  const hint = $('predict-hint');
  if (hint && user) hint.textContent = `Predict runs for over ${currentState.over} (innings ${currentState.innings}).`;
}

/* ---------------- RECENT BALLS ---------------- */
function renderRecentBalls() {
  const el = $('recent-balls');
  if (!el) return;
  el.innerHTML = recentBalls.map(b => {
    const label = b.wicket ? 'W' : b.runs;
    const cls = b.wicket ? 'ball-w' : b.runs === 6 ? 'ball-6' : b.runs === 4 ? 'ball-4' : '';
    return `<span class="ball-pill ${cls}">${label}</span>`;
  }).join('');
}

/* ---------------- FEED ---------------- */
function addFeed(ball) {
  if (ball.seq <= lastSeq) return;
  lastSeq = ball.seq;
  localStorage.setItem('lastSeq', lastSeq);

  recentBalls.push(ball);
  if (recentBalls.length > 6) recentBalls.shift();
  renderRecentBalls();

  const div = document.createElement('div');
  div.className = 'feed-item';
  div.dataset.seq = ball.seq;
  div.innerHTML = `
    <span class="runs">${ball.runs}${ball.wicket ? '<span class="wicket"> W</span>' : ''}</span>
    ${ball.over}.${ball.ball}
    ${ball.commentary ? `<div class="commentary">${escapeHtml(ball.commentary)}</div>` : ''}
  `;
  const feed = $('feed');
  feed.prepend(div);
  if (autoscroll && currentView === 'feed') feed.scrollTop = 0;
}

function updateCommentary(seq, text) {
  const el = document.querySelector(`.feed-item[data-seq="${seq}"] .commentary`);
  if (el) { el.textContent = text; return; }
  const item = document.querySelector(`.feed-item[data-seq="${seq}"]`);
  if (item) {
    const d = document.createElement('div');
    d.className = 'commentary';
    d.textContent = text;
    item.appendChild(d);
  }
}

/* ---------------- CHAT ---------------- */
function addChat(msg) {
  const div = document.createElement('div');
  div.className = 'chat-item';
  div.innerHTML = `<span class="name">${escapeHtml(msg.name)}</span>${escapeHtml(msg.text)}`;
  const box = $('chat-messages');
  box.appendChild(div);
  box.scrollTop = box.scrollHeight;
}

/* ---------------- LEADERBOARD ---------------- */
async function loadLeaderboard() {
  const res = await fetch(`/api/matches/${MATCH_ID}/leaderboard`);
  const data = await res.json();
  $('leaderboard').innerHTML = data.leaderboard.map(r =>
    `<li><span class="lb-name">${escapeHtml(r.name)}</span>
      <span class="lb-score">${r.correct} ✓ / ${r.predictions}</span></li>`
  ).join('') || '<li style="color:var(--dim);font-size:0.82rem">No predictions yet</li>';
}

/* ---------------- PROFILE ---------------- */
async function loadProfile() {
  if (!token) {
    $('profile-head').innerHTML = `<div>Login to see your profile.</div>`;
    $('profile-stats').innerHTML = '';
    $('profile-recent').innerHTML = '';
    return;
  }
  const res = await fetch('/api/me/stats', { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) {
    $('profile-head').innerHTML = `<div>Session expired. Login again.</div>`;
    return;
  }
  const d = await res.json();
  const initial = (d.user.name || 'U').charAt(0).toUpperCase();
  $('profile-head').innerHTML = `
    <div class="profile-avatar">${escapeHtml(initial)}</div>
    <div>
      <div class="profile-name">${escapeHtml(d.user.name)}</div>
      <div class="profile-email">${escapeHtml(d.user.email)} · ${escapeHtml(d.user.role)}</div>
    </div>`;
  const accuracy = d.predictions > 0 ? Math.round((d.correct / d.predictions) * 100) : 0;
  $('profile-stats').innerHTML = `
    <div class="stat-box"><div class="num">${d.predictions}</div><div class="lbl">Predictions</div></div>
    <div class="stat-box"><div class="num">${d.correct}</div><div class="lbl">Correct</div></div>
    <div class="stat-box"><div class="num">${accuracy}%</div><div class="lbl">Accuracy</div></div>`;
  $('profile-recent').innerHTML = (d.recent || []).map(r => {
    const status = r.correct === 1 ? '<span class="ok">correct</span>'
      : r.correct === 0 ? '<span class="no">wrong</span>'
      : '<span class="pending">pending</span>';
    return `<div class="recent-pred">
      <span>Innings ${r.innings} · Over ${r.over} · ${r.bucket}</span>
      ${status}
    </div>`;
  }).join('') || '<div style="color:var(--dim);font-size:0.84rem">No predictions yet.</div>';
}

/* ---------------- WORM + OVER SUMMARY ---------------- */
async function loadOvers() {
  const res = await fetch(`/api/matches/${MATCH_ID}/overs`);
  const data = await res.json();
  wormData = data.overs || [];
  renderWorm();
  renderOverSummary();
}

function renderWorm() {
  const el = $('worm');
  if (!el) return;
  if (!wormData.length) {
    el.innerHTML = '<div style="color:var(--dim);font-size:0.8rem">Waiting for first over…</div>';
    return;
  }
  const W = 400, H = 160, padL = 28, padR = 10, padT = 10, padB = 20;
  const maxOver = Math.max(20, ...wormData.map(d => d.over + 1));
  let cum = 0;
  const points = wormData.map(d => {
    cum += d.runs;
    const x = padL + ((d.over) / maxOver) * (W - padL - padR);
    const y = H - padB - (cum / 200) * (H - padT - padB);
    return { x, y, cum, over: d.over, innings: d.innings };
  });
  const path = points.map((p, i) => (i === 0 ? 'M' : 'L') + p.x.toFixed(1) + ' ' + p.y.toFixed(1)).join(' ');
  let grid = '';
  for (let i = 0; i <= 4; i++) {
    const y = padT + (i / 4) * (H - padT - padB);
    grid += `<line class="grid-line" x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" />`;
  }
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
    ${grid}
    <path class="line" d="${path}" />
    <text x="${padL}" y="${H - 4}">overs</text>
    <text x="${W - 40}" y="${padT + 10}">runs</text>
  </svg>`;
}

function renderOverSummary() {
  const el = $('over-summary');
  if (!el) return;
  if (!wormData.length) {
    el.innerHTML = '<div style="color:var(--dim);font-size:0.8rem">No overs yet.</div>';
    return;
  }
  el.innerHTML = wormData.slice(-12).map(d => {
    const cls = d.wickets > 0 ? 'over-chip wicket' : d.runs >= 11 ? 'over-chip big' : 'over-chip';
    return `<span class="${cls}">I${d.innings} ${d.over}: ${d.runs}${d.wickets ? ' W' + d.wickets : ''}</span>`;
  }).join('');
}

/* ---------------- INITIAL ---------------- */
async function loadInitial() {
  const res = await fetch('/api/matches');
  const data = await res.json();
  const m = data.matches[0];
  if (m) {
    $('match-title').textContent = m.name;
    $('match-venue').textContent = m.venue || '';
    applyState(m.state);
  }

  const ballsRes = await fetch(`/api/matches/${MATCH_ID}/balls?since=0`);
  const ballsData = await ballsRes.json();
  for (const b of ballsData.balls) {
    if (b.seq > lastSeq) addFeed(b);
  }

  const chatRes = await fetch(`/api/matches/${MATCH_ID}/chat`);
  const chatData = await chatRes.json();
  for (const m of chatData.messages) addChat(m);

  loadOvers();
}

/* ---------------- WS ---------------- */
function setConn(state) {
  const el = $('conn-status');
  if (!el) return;
  el.className = 'conn-status ' + (state === 'ok' ? 'ok' : state === 'bad' ? 'bad' : '');
  el.textContent = state === 'ok' ? 'live' : state === 'bad' ? 'reconnecting…' : 'connecting…';
}

function connectWS() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}/ws?since=${lastSeq}`);
  ws.onopen = () => {
    setConn('ok');
    $('status').textContent = 'Connected';
  };
  ws.onclose = () => {
    setConn('bad');
    $('status').textContent = 'Disconnected, reconnecting...';
    setTimeout(connectWS, 1500);
  };
  ws.onerror = () => setConn('bad');
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.type === 'state') {
      applyState(msg.state);
      loadOvers();
    } else if (msg.type === 'ball') {
      addFeed(msg.ball);
    } else if (msg.type === 'commentary') {
      updateCommentary(msg.seq, msg.text);
    } else if (msg.type === 'chat') {
      addChat(msg.message);
    } else if (msg.type === 'wicket') {
      showToast('WICKET!');
    }
  };
}

/* ---------------- TOAST ---------------- */
let toastTimer;
function showToast(text) {
  const el = $('toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

/* ---------------- PREDICTIONS ---------------- */
document.querySelectorAll('#prediction-buttons button').forEach(btn => {
  btn.onclick = async () => {
    if (!token) return (location.href = '/login');
    const key = `${currentState.innings}-${currentState.over}`;
    if (predictedKey === key) {
      $('prediction-status').textContent = 'Already predicted this over.';
      $('prediction-status').className = 'pred-status error';
      return;
    }
    btn.disabled = true;
    const res = await fetch(`/api/matches/${MATCH_ID}/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        innings: currentState.innings,
        over: currentState.over,
        bucket: btn.dataset.bucket
      })
    });
    const data = await res.json();
    if (res.ok) {
      predictedKey = key;
      $('prediction-status').textContent = `Predicted ${btn.dataset.bucket} for over ${currentState.over}.`;
      $('prediction-status').className = 'pred-status success';
      document.querySelectorAll('#prediction-buttons button').forEach(b => b.disabled = true);
    } else {
      btn.disabled = false;
      $('prediction-status').textContent = data.error || 'Error';
      $('prediction-status').className = 'pred-status error';
    }
    loadLeaderboard();
  };
});

/* ---------------- CHAT ---------------- */
$('chat-form').onsubmit = async (e) => {
  e.preventDefault();
  if (!token) return (location.href = '/login');
  const input = $('chat-input');
  const text = input.value.trim();
  if (!text) return;
  const res = await fetch(`/api/matches/${MATCH_ID}/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ text })
  });
  if (res.ok) input.value = '';
  else {
    const data = await res.json();
    showToast(data.error || 'Blocked');
  }
};

/* ---------------- ASK ---------------- */
$('ask-form').onsubmit = async (e) => {
  e.preventDefault();
  if (!token) return (location.href = '/login');
  const question = $('ask-input').value.trim();
  if (!question) return;
  $('ask-answer').textContent = 'Thinking...';
  const res = await fetch(`/api/matches/${MATCH_ID}/ask`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ question })
  });
  const data = await res.json();
  $('ask-answer').textContent = res.ok ? data.answer : (data.error || 'Error');
};

document.querySelectorAll('#ask-suggestions button').forEach(b => {
  b.onclick = () => {
    $('ask-input').value = b.dataset.q;
    $('ask-form').dispatchEvent(new Event('submit'));
  };
});

/* ---------------- ADMIN ---------------- */
async function adminPost(path) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` }
  });
  const data = await res.json();
  $('admin-status').textContent = res.ok ? JSON.stringify(data) : (data.error || 'Error');
  $('admin-status').className = 'pred-status ' + (res.ok ? 'success' : 'error');
}
$('sim-pause') && ($('sim-pause').onclick = () => adminPost('/api/admin/simulator/pause'));
$('sim-resume') && ($('sim-resume').onclick = () => adminPost('/api/admin/simulator/resume'));
$('sim-wicket') && ($('sim-wicket').onclick = () => adminPost('/api/admin/simulator/wicket'));

/* ---------------- SIDEBAR / AUTOSCROLL ---------------- */
$('menu-btn').onclick = () => {
  $('sidebar').classList.toggle('open');
  $('sidebar-overlay').classList.toggle('show');
};
$('sidebar-overlay').onclick = closeSidebar;
$('autoscroll-toggle').onchange = (e) => { autoscroll = e.target.checked; };

/* ---------------- BOOT ---------------- */
updateAuthBar();
loadInitial();
connectWS();
handleHash();