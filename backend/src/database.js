import Database from "better-sqlite3";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

const schemaVersion = 1;

function migrateSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  const migration = db.prepare(
    "SELECT version FROM schema_migrations WHERE version = ?",
  ).get(schemaVersion);
  if (migration) return;

  const applySchema = db.transaction(() => {
    db.exec(`
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL COLLATE NOCASE UNIQUE,
        name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'user'
      );

      CREATE TABLE items (
        id TEXT PRIMARY KEY,
        owner_id TEXT NOT NULL REFERENCES users(id),
        payload TEXT NOT NULL CHECK (json_valid(payload)),
        updated_at TEXT,
        archived_at TEXT
      );
      CREATE INDEX items_owner_updated ON items(owner_id, updated_at);

      CREATE TABLE sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id),
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        revoked_at TEXT
      );
      CREATE INDEX sessions_user_expires ON sessions(user_id, expires_at);

      CREATE TABLE app_metadata (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
    db.prepare(
      "INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)",
    ).run(schemaVersion, new Date().toISOString());
  });
  applySchema();
}

function importLegacyJson(db, legacyFile) {
  if (!legacyFile || !existsSync(legacyFile)) return;
  const marker = db.prepare(
    "SELECT value FROM app_metadata WHERE key = ?",
  ).get("legacy-json-import-v1");
  if (marker) return;

  const data = JSON.parse(readFileSync(legacyFile, "utf8"));
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("Legacy database must contain a JSON object.");
  }
  for (const key of ["users", "items", "sessions"]) {
    if (data[key] != null && !Array.isArray(data[key])) {
      throw new Error(`Legacy database field '${key}' must be an array.`);
    }
  }

  const insertUser = db.prepare(`
    INSERT INTO users (id, email, name, password_hash, role)
    VALUES (@id, @email, @name, @passwordHash, @role)
  `);
  const insertItem = db.prepare(`
    INSERT INTO items (id, owner_id, payload, updated_at, archived_at)
    VALUES (@id, @ownerId, @payload, @updatedAt, @archivedAt)
  `);
  const insertSession = db.prepare(`
    INSERT INTO sessions (id, user_id, created_at, expires_at, revoked_at)
    VALUES (@id, @userId, @createdAt, @expiresAt, @revokedAt)
  `);
  const markImported = db.prepare(
    "INSERT INTO app_metadata (key, value) VALUES (?, ?)",
  );

  const importData = db.transaction(() => {
    for (const user of data.users || []) {
      if (
        typeof user.id !== "string" ||
        typeof user.email !== "string" ||
        typeof user.name !== "string" ||
        typeof (user.passwordHash || user.password) !== "string"
      ) {
        throw new Error("Legacy database contains an invalid user record.");
      }
      insertUser.run({
        id: user.id,
        email: user.email,
        name: user.name,
        passwordHash: user.passwordHash || user.password,
        role: typeof user.role === "string" ? user.role : "user",
      });
    }

    for (const item of data.items || []) {
      if (typeof item.id !== "string" || typeof item.ownerId !== "string") {
        throw new Error("Legacy database contains an item without an ID or owner.");
      }
      insertItem.run({
        id: item.id,
        ownerId: item.ownerId,
        payload: JSON.stringify(item),
        updatedAt: item.updatedAt || null,
        archivedAt: item.archivedAt || null,
      });
    }

    for (const session of data.sessions || []) {
      if (
        typeof session.id !== "string" ||
        typeof session.userId !== "string" ||
        typeof session.createdAt !== "string" ||
        typeof session.expiresAt !== "string"
      ) {
        throw new Error("Legacy database contains an invalid session record.");
      }
      insertSession.run({
        id: session.id,
        userId: session.userId,
        createdAt: session.createdAt,
        expiresAt: session.expiresAt,
        revokedAt: session.revokedAt || null,
      });
    }

    markImported.run("legacy-json-import-v1", new Date().toISOString());
  });
  importData();
}

export function openDatabase(databaseFile, legacyFile) {
  mkdirSync(path.dirname(databaseFile), { recursive: true });
  const db = new Database(databaseFile);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  migrateSchema(db);
  importLegacyJson(db, legacyFile);
  return db;
}