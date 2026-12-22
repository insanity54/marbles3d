import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { existsSync } from "node:fs";

const DB_PATH = "./data/marbles.db";
const BACKUP_PATH = "./data/marbles.db.backup";

let _db: Database | null = null;

function ensureTables(db: Database) {
  db.run(`CREATE TABLE IF NOT EXISTS players (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    youtube_id TEXT,
    username TEXT,
    avatar_url TEXT,
    comment_text TEXT,
    source_url TEXT
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS games (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    winner_id INTEGER,
    status TEXT
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS levels (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT,
    config TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);
  const levelCols = db.query("PRAGMA table_info(levels)").all() as { name: string }[];
  const hasLevelCol = (name: string) => levelCols.some(c => c.name === name);
  if (!hasLevelCol("user_id")) db.run("ALTER TABLE levels ADD COLUMN user_id INTEGER");
  if (!hasLevelCol("updated_by")) db.run("ALTER TABLE levels ADD COLUMN updated_by INTEGER");
  if (!hasLevelCol("save_count")) db.run("ALTER TABLE levels ADD COLUMN save_count INTEGER DEFAULT 0");
  if (!hasLevelCol("updated_at")) db.run("ALTER TABLE levels ADD COLUMN updated_at DATETIME");
  db.run(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL DEFAULT '',
    webauthn_user_id TEXT UNIQUE,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS passkeys (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    credential_id TEXT UNIQUE NOT NULL,
    public_key TEXT NOT NULL,
    alg INTEGER NOT NULL,
    counter INTEGER NOT NULL DEFAULT 0,
    transports TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);
  db.run("DELETE FROM sessions WHERE expires_at <= ?", [Date.now()]);
  const count = db.query("SELECT COUNT(*) as c FROM levels").get() as { c: number };
  if (count.c === 0) {
    db.run("INSERT INTO levels (name, config) VALUES (?, ?)", ["Level 1", JSON.stringify({ level: 1 })]);
    db.run("INSERT INTO levels (name, config) VALUES (?, ?)", ["Level 2", JSON.stringify({ level: 2 })]);
  } else {
    // Ensure level 2 exists
    const l2 = db.query("SELECT COUNT(*) as c FROM levels WHERE id = 2").get() as { c: number };
    if (l2.c === 0) {
      db.run("INSERT INTO levels (name, config) VALUES (?, ?)", ["Level 2", JSON.stringify({ level: 2 })]);
    }
    // Ensure level 3 exists
    const l3 = db.query("SELECT COUNT(*) as c FROM levels WHERE id = 3").get() as { c: number };
    if (l3.c === 0) {
      db.run("INSERT INTO levels (name, config) VALUES (?, ?)", ["Level 3", JSON.stringify({ level: 3 })]);
    }
    // Ensure level 4 exists
    const l4 = db.query("SELECT COUNT(*) as c FROM levels WHERE id = 4").get() as { c: number };
    if (l4.c === 0) {
      db.run("INSERT INTO levels (name, config) VALUES (?, ?)", ["Level 4", JSON.stringify({ level: 4 })]);
    }
  }
}

export function getDb(): Database {
  if (!_db) {
    try { mkdirSync("./data", { recursive: true }); } catch {}
    _db = new Database(DB_PATH);
    ensureTables(_db);
  }
  return _db;
}

export async function initDB() {
  try { mkdirSync("./data", { recursive: true }); } catch {}
  if (existsSync(DB_PATH)) {
    try {
      const file = Bun.file(DB_PATH);
      await Bun.write(BACKUP_PATH, file);
    } catch {}
  }
  if (!_db) _db = new Database(DB_PATH);
  ensureTables(_db);
  console.log("Database initialized");
}
