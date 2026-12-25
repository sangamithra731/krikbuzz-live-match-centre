import 'dotenv/config';
import express from 'express';
import { WebSocketServer } from 'ws';
import http from 'http';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import db, { seedAdmin } from './db.js';
import { signToken, authMiddleware, adminMiddleware } from './auth.js';
import { answerQuestion, moderateMessage } from './ai.js';
import { startSimulator, setPaused, forceWicket } from './simulator.js';

const app = express();
app.use(express.json({ limit: '10kb' }));
app.use(express.static('public'));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
const clients = new Map();

function broadcast(msg) {
  const data = JSON.stringify(msg);
  for (const ws of clients.keys()) {
    if (ws.readyState === 1) ws.send(data);
  }
}

const heartbeat = setInterval(() => {
  for (const ws of clients.keys()) {
    if (ws.isAlive === false) { ws.terminate(); clients.delete(ws); continue; }
    ws.isAlive = false;
    try { ws.ping(); } catch {}
  }
}, 30_000);

wss.on('connection', (ws, req) => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  const url = new URL(req.url, 'http://localhost');
  const since = Number(url.searchParams.get('since') || 0);
  clients.set(ws, { since });

  const state = db.prepare('SELECT * FROM match_state WHERE match_id = ?').get('demo');
  if (state && ws.readyState === 1) ws.send(JSON.stringify({ type: 'state', state }));

  const missed = db.prepare(
    'SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC'
  ).all('demo', since);
  for (const b of missed) {
    if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'ball', ball: b }));
    if (b.commentary && ws.readyState === 1) {
      ws.send(JSON.stringify({ type: 'commentary', seq: b.seq, text: b.commentary }));
    }
  }

  ws.on('close', () => clients.delete(ws));
});

const buckets = new Map();
function rateLimit(key, max, windowMs) {
  const now = Date.now();
  const b = buckets.get(key) || { count: 0, reset: now + windowMs };
  if (now > b.reset) { b.count = 0; b.reset = now + windowMs; }
  b.count++;
  buckets.set(key, b);
  return b.count <= max;
}
function clientIp(req) {
  return (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').toString().split(',')[0].trim();
}
app.use((req, res, next) => {
  if (req.method === 'POST' && req.path.startsWith('/api/')) {
    const ip = clientIp(req);
    if (!rateLimit(`post:${ip}`, 60, 60_000)) return res.status(429).json({ error: 'Too many requests' });
  }
  next();
});

app.get('/api/health', (req, res) => {
  try {
    db.prepare('SELECT 1').get();
    res.json({ status: 'ok', db: 'ok', ts: Date.now() });
  } catch {
    res.status(500).json({ status: 'error', db: 'down' });
  }
});

app.post('/api/auth/signup', (req, res) => {
  const { email, password, name } = req.body;
  if (!email || !password || !name) return res.status(400).json({ error: 'Missing fields' });
  if (String(password).length < 6) return res.status(400).json({ error: 'Password too short' });
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) return res.status(409).json({ error: 'Email exists' });
  const hash = bcrypt.hashSync(password, 10);
  const info = db.prepare('INSERT INTO users (email, password, name) VALUES (?, ?, ?)').run(email, hash, name);
  const user = { id: Number(info.lastInsertRowid), email, name, role: 'fan' };
  res.json({ token: signToken(user), user });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user || !bcrypt.compareSync(password, user.password)) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }
  res.json({
    token: signToken(user),
    user: { id: user.id, email: user.email, name: user.name, role: user.role }
  });
});

app.get('/api/matches', (req, res) => {
  const state = db.prepare('SELECT * FROM match_state WHERE match_id = ?').get('demo');
  res.json({
    matches: [{
      id: 'demo',
      name: 'India vs Australia — Demo T20',
      venue: 'Wankhede Stadium, Mumbai',
      state
    }]
  });
});

app.get('/api/matches/:id/balls', (req, res) => {
  const since = Number(req.query.since || 0);
  const balls = db.prepare(
    'SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC'
  ).all(req.params.id, since);
  res.json({ balls });
});

app.get('/api/matches/:id/overs', (req, res) => {
  // runs per completed over for worm/over-summary
  const rows = db.prepare(`
    SELECT innings, over, SUM(runs) AS runs, SUM(wicket) AS wickets, COUNT(*) AS balls
    FROM balls WHERE match_id = ?
    GROUP BY innings, over
    ORDER BY innings ASC, over ASC
  `).all(req.params.id);
  res.json({ overs: rows });
});

app.post('/api/matches/:id/predictions', authMiddleware, (req, res) => {
  const { innings, over, bucket } = req.body;
  const { id: userId } = req.user;
  if (!['0-5', '6-10', '11+'].includes(bucket)) return res.status(400).json({ error: 'Invalid bucket' });
  const existing = db.prepare(
    'SELECT id FROM predictions WHERE user_id = ? AND match_id = ? AND innings = ? AND over = ?'
  ).get(userId, req.params.id, innings, over);
  if (existing) return res.status(409).json({ error: 'Already predicted this over' });
  db.prepare(
    'INSERT INTO predictions (user_id, match_id, innings, over, bucket) VALUES (?, ?, ?, ?, ?)'
  ).run(userId, req.params.id, innings, over, bucket);
  res.json({ ok: true });
});

app.get('/api/matches/:id/leaderboard', (req, res) => {
  const rows = db.prepare(`
    SELECT u.name,
           COUNT(p.id) AS predictions,
           COALESCE(SUM(CASE WHEN p.correct = 1 THEN 1 ELSE 0 END), 0) AS correct
    FROM predictions p JOIN users u ON u.id = p.user_id
    WHERE p.match_id = ?
    GROUP BY u.id
    ORDER BY correct DESC, predictions DESC
    LIMIT 20
  `).all(req.params.id);
  res.json({ leaderboard: rows });
});

app.post('/api/matches/:id/chat', authMiddleware, async (req, res) => {
  const { text } = req.body;
  if (!text || text.length > 200) return res.status(400).json({ error: 'Invalid message' });
  const mod = await moderateMessage(text);
  if (!mod.allowed) return res.status(422).json({ error: 'Message blocked', reason: mod.reason });
  const info = db.prepare('INSERT INTO chat (user_id, match_id, text) VALUES (?, ?, ?)')
    .run(req.user.id, req.params.id, text);
  const msg = {
    id: Number(info.lastInsertRowid),
    user_id: req.user.id,
    name: req.user.name,
    text,
    created_at: Date.now()
  };
  broadcast({ type: 'chat', message: msg });
  res.json({ ok: true, message: msg });
});

app.get('/api/matches/:id/chat', (req, res) => {
  const messages = db.prepare(`
    SELECT c.id, c.text, c.created_at, u.name FROM chat c JOIN users u ON u.id = c.user_id
    WHERE c.match_id = ? ORDER BY c.id DESC LIMIT 50
  `).all(req.params.id).reverse();
  res.json({ messages });
});

app.post('/api/matches/:id/ask', authMiddleware, async (req, res) => {
  const { question } = req.body;
  if (!question) return res.status(400).json({ error: 'No question' });
  const state = db.prepare('SELECT * FROM match_state WHERE match_id = ?').get(req.params.id);
  const recent = db.prepare(
    'SELECT * FROM balls WHERE match_id = ? ORDER BY seq DESC LIMIT 6'
  ).all(req.params.id);
  const facts = {
    score: state.score, wickets: state.wickets,
    over: state.over, ball: state.ball,
    innings: state.innings, target: state.target,
    recentBalls: recent.map(b => `${b.runs}${b.wicket ? 'W' : ''}`)
  };
  const answer = await answerQuestion(question, facts);
  res.json({ answer });
});

// ---- profile stats ----
app.get('/api/me/stats', authMiddleware, (req, res) => {
  const uid = req.user.id;
  const pred = db.prepare(`
    SELECT COUNT(*) AS total,
           COALESCE(SUM(CASE WHEN correct = 1 THEN 1 ELSE 0 END), 0) AS correct
    FROM predictions WHERE user_id = ?
  `).get(uid);
  const chats = db.prepare('SELECT COUNT(*) AS total FROM chat WHERE user_id = ?').get(uid);
  const recent = db.prepare(`
    SELECT innings, over, bucket, correct FROM predictions
    WHERE user_id = ? ORDER BY id DESC LIMIT 10
  `).all(uid);
  res.json({
    user: { id: req.user.id, name: req.user.name, email: req.user.email, role: req.user.role },
    predictions: pred.total,
    correct: pred.correct,
    chats: chats.total,
    recent
  });
});

// ---- admin simulator controls ----
app.post('/api/admin/simulator/pause', authMiddleware, adminMiddleware, (req, res) => {
  setPaused(true);
  broadcast({ type: 'sim', paused: true });
  res.json({ ok: true, paused: true });
});
app.post('/api/admin/simulator/resume', authMiddleware, adminMiddleware, (req, res) => {
  setPaused(false);
  broadcast({ type: 'sim', paused: false });
  res.json({ ok: true, paused: false });
});
app.post('/api/admin/simulator/wicket', authMiddleware, adminMiddleware, (req, res) => {
  forceWicket();
  res.json({ ok: true });
});

app.get('/login', (req, res) => {
  res.sendFile(path.resolve('public/login.html'));
});

seedAdmin();
startSimulator(broadcast);

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Krikbuzz running on http://localhost:${PORT}`));
server.on('close', () => clearInterval(heartbeat));