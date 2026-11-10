import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';

export type DB = Database.Database;

// Append-only. Each entry runs once, tracked via PRAGMA user_version.
const migrations: string[] = [
  `
  CREATE TABLE todos (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    title               TEXT    NOT NULL,
    detail              TEXT,
    due_at              TEXT,
    priority            TEXT    NOT NULL DEFAULT 'medium'
                        CHECK (priority IN ('critical', 'high', 'medium', 'low')),
    position            INTEGER NOT NULL,
    notify_before_hours REAL,
    notify_every_hours  REAL,
    completed_at        TEXT,
    last_notified_at    TEXT,
    last_notified_state TEXT,
    created_at          TEXT    NOT NULL,
    updated_at          TEXT    NOT NULL
  );
  CREATE INDEX todos_open_position ON todos (position) WHERE completed_at IS NULL;
  CREATE INDEX todos_completed_at ON todos (completed_at) WHERE completed_at IS NOT NULL;
  `,
  // repeat: JSON rule. repeat_start: first occurrence of the series, which fixed schedules count from.
  `
  ALTER TABLE todos ADD COLUMN repeat TEXT;
  ALTER TABLE todos ADD COLUMN repeat_start TEXT;
  `,
];

export function openDatabase(path: string): DB {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  migrate(db);
  return db;
}

function migrate(db: DB): void {
  const current = db.pragma('user_version', { simple: true }) as number;
  for (let v = current; v < migrations.length; v++) {
    db.transaction(() => {
      db.exec(migrations[v]!);
      db.pragma(`user_version = ${v + 1}`);
    })();
  }
}
