import initSqlJs from 'sql.js';
import fs from 'node:fs';
import bcrypt from 'bcryptjs';

const DB_PATH = './krikbuzz.db';
const SQL = await initSqlJs();
const rawDb = fs.existsSync(DB_PATH)
  ? new SQL.Database(fs.readFileSync(DB_PATH))
  : new SQL.Database();

function saveDb() {
  fs.writeFileSync(DB_PATH, Buffer.from(rawDb.export()));
}

const db = {
  exec(sql) {
    rawDb.run(sql);
    saveDb();
  },
  prepare(sql) {
    return {
      get(...params) {
        const stmt = rawDb.prepare(sql);
        try {
          stmt.bind(params);
          return stmt.step() ? stmt.getAsObject() : undefined;
        } finally {
          stmt.free();
        }
      },
      all(...params) {
        const stmt = rawDb.prepare(sql);
        const rows = [];
        try {
          stmt.bind(params);
          while (stmt.step()) rows.push(stmt.getAsObject());
          return rows;
        } finally {
          stmt.free();
        }
      },
      run(...params) {
        rawDb.run(sql, params);
        const row = rawDb.exec('SELECT last_insert_rowid() AS id, changes() AS changes');
        const lastInsertRowid = row[0]?.values[0]?.[0] ?? 0;
        const changes = row[0]?.values[0]?.[1] ?? 0;
        saveDb();
        return { lastInsertRowid, changes };
      }
    };
  }
};

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    name TEXT NOT NULL,
    role TEXT DEFAULT 'fan',
    created_at INTEGER DEFAULT (unixepoch())
  );
  CREATE TABLE IF NOT EXISTS balls (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    match_id TEXT NOT NULL,
    innings INTEGER NOT NULL,
    over INTEGER NOT NULL,
    ball INTEGER NOT NULL,
    runs INTEGER NOT NULL,
    wicket INTEGER DEFAULT 0,
    extra TEXT DEFAULT '',
    commentary TEXT DEFAULT '',
    created_at INTEGER DEFAULT (unixepoch())
  );
  CREATE TABLE IF NOT EXISTS predictions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    match_id TEXT NOT NULL,
    innings INTEGER NOT NULL,
    over INTEGER NOT NULL,
    bucket TEXT NOT NULL,
    correct INTEGER DEFAULT NULL,
    created_at INTEGER DEFAULT (unixepoch()),
    UNIQUE(user_id, match_id, innings, over)
  );
  CREATE TABLE IF NOT EXISTS chat (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    match_id TEXT NOT NULL,
    text TEXT NOT NULL,
    created_at INTEGER DEFAULT (unixepoch())
  );
  CREATE TABLE IF NOT EXISTS match_state (
    match_id TEXT PRIMARY KEY,
    innings INTEGER DEFAULT 1,
    over INTEGER DEFAULT 0,
    ball INTEGER DEFAULT 0,
    score INTEGER DEFAULT 0,
    wickets INTEGER DEFAULT 0,
    target INTEGER DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS game_scores (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    match_id TEXT NOT NULL,
    runs INTEGER NOT NULL,
    sixes INTEGER DEFAULT 0,
    fours INTEGER DEFAULT 0,
    balls INTEGER NOT NULL,
    created_at INTEGER DEFAULT (unixepoch())
  );
`);

export function seedAdmin() {
  const email = process.env.ADMIN_EMAIL || 'admin@krikbuzz.live';
  const password = process.env.ADMIN_PASSWORD || 'change-me-before-deploy';
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (!existing) {
    const hash = bcrypt.hashSync(password, 10);
    db.prepare('INSERT INTO users (email, password, name, role) VALUES (?, ?, ?, ?)')
      .run(email, hash, 'Admin', 'admin');
  }
  const demo = db.prepare('SELECT match_id FROM match_state WHERE match_id = ?').get('demo');
  if (!demo) {
    db.prepare('INSERT INTO match_state (match_id, innings, over, ball, score, wickets, target) VALUES (?, 1, 0, 0, 0, 0, 0)')
      .run('demo');
  }
}

export default db;