import db from './db.js';
import { generateCommentary } from './ai.js';

const BALL_INTERVAL_MS = 2500;
const TOTAL_OVERS = 20;
let paused = false;
let forcedWicket = false;

export function setPaused(v) { paused = !!v; }
export function forceWicket() { forcedWicket = true; }

function getState() {
  return db.prepare('SELECT * FROM match_state WHERE match_id = ?').get('demo');
}
function pickRuns() {
  const r = Math.random();
  if (r < 0.35) return 0;
  if (r < 0.55) return 1;
  if (r < 0.65) return 2;
  if (r < 0.70) return 3;
  if (r < 0.85) return 4;
  if (r < 0.90) return 6;
  return 0;
}
function pickWicket() {
  if (forcedWicket) { forcedWicket = false; return 1; }
  return Math.random() < 0.08 ? 1 : 0;
}
function bucketFor(runs) {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}
function evaluatePredictions(innings, over) {
  const total = db.prepare(
    'SELECT COALESCE(SUM(runs),0) AS total FROM balls WHERE match_id = ? AND innings = ? AND over = ?'
  ).get('demo', innings, over).total;
  const bucket = bucketFor(total);
  db.prepare(
    'UPDATE predictions SET correct = CASE WHEN bucket = ? THEN 1 ELSE 0 END WHERE match_id = ? AND innings = ? AND over = ?'
  ).run(bucket, 'demo', innings, over);
}

export function startSimulator(broadcast) {
  setInterval(() => {
    if (paused) return;
    try {
      const state = getState();
      if (!state) return;

      let { innings, over, ball, score, wickets, target } = state;
      ball += 1;
      const runs = pickRuns();
      const wicket = pickWicket();
      score += runs;
      wickets += wicket;

      const info = db.prepare(
        'INSERT INTO balls (match_id, innings, over, ball, runs, wicket) VALUES (?, ?, ?, ?, ?, ?)'
      ).run('demo', innings, over, ball, runs, wicket);
      const seq = Number(info.lastInsertRowid);

      const ballObj = { seq, match_id: 'demo', innings, over, ball, runs, wicket, commentary: '' };
      broadcast({ type: 'ball', ball: ballObj });
      if (wicket) broadcast({ type: 'wicket', seq });

      generateCommentary(ballObj).then((text) => {
        db.prepare('UPDATE balls SET commentary = ? WHERE seq = ?').run(text, seq);
        broadcast({ type: 'commentary', seq, text });
      }).catch(() => {});

      if (ball >= 6) {
        evaluatePredictions(innings, over);
        ball = 0;
        over += 1;
      }
      if (over >= TOTAL_OVERS) {
        if (innings === 1) {
          target = score + 1;
          innings = 2; over = 0; ball = 0; score = 0; wickets = 0;
        } else {
          innings = 1; over = 0; ball = 0; score = 0; wickets = 0; target = 0;
        }
      }

      db.prepare(
        'UPDATE match_state SET innings=?, over=?, ball=?, score=?, wickets=?, target=? WHERE match_id=?'
      ).run(innings, over, ball, score, wickets, target, 'demo');

      const newState = getState();
      broadcast({ type: 'state', state: newState });
    } catch (err) {
      console.error('simulator tick failed:', err);
    }
  }, BALL_INTERVAL_MS);
}