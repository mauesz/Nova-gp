const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const dbPath = process.env.DATABASE_PATH || './data/nova-play.sqlite';
fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS resellers (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','blocked')),
  credits INTEGER NOT NULL DEFAULT 0 CHECK(credits >= 0),
  max_devices_per_license INTEGER NOT NULL DEFAULT 1 CHECK(max_devices_per_license BETWEEN 1 AND 50),
  license_validity_days INTEGER NOT NULL DEFAULT 30 CHECK(license_validity_days BETWEEN 1 AND 3650),
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS licenses (
  id TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL UNIQUE,
  code_hint TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','blocked','expired')),
  max_devices INTEGER NOT NULL DEFAULT 1 CHECK(max_devices BETWEEN 1 AND 50),
  expires_at TEXT,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  reseller_id TEXT REFERENCES resellers(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS devices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  license_id TEXT NOT NULL REFERENCES licenses(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL,
  device_name TEXT NOT NULL DEFAULT 'Android TV',
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','blocked')),
  token_hash TEXT,
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL,
  UNIQUE(license_id, device_id)
);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event TEXT NOT NULL,
  license_id TEXT,
  device_ref TEXT,
  created_at TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS credit_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reseller_id TEXT NOT NULL REFERENCES resellers(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL,
  balance_after INTEGER NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_devices_license ON devices(license_id);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at);
CREATE INDEX IF NOT EXISTS idx_credit_reseller ON credit_ledger(reseller_id);
`);

const cols = db.prepare("PRAGMA table_info(licenses)").all().map(c => c.name);
if (!cols.includes('reseller_id')) {
  db.exec('ALTER TABLE licenses ADD COLUMN reseller_id TEXT REFERENCES resellers(id) ON DELETE SET NULL');
}
db.exec('CREATE INDEX IF NOT EXISTS idx_licenses_reseller ON licenses(reseller_id)');
module.exports = db;
