import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { openDatabase } from "../src/database.js";

test("SQLite migrates legacy records once and enforces transactional ownership", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "otarafiles-sqlite-test-"));
  const databaseFile = path.join(directory, "inventory.sqlite");
  const legacyFile = path.join(directory, "legacy.json");
  const legacyData = {
    users: [{
      id: "legacy-user",
      email: "legacy@example.com",
      name: "Legacy User",
      password: "hashed-password",
      role: "user",
    }],
    items: [{
      id: "legacy-item",
      ownerId: "legacy-user",
      name: "Imported item",
      updatedAt: "2026-01-01T00:00:00.000Z",
    }],
    sessions: [{
      id: "legacy-session",
      userId: "legacy-user",
      createdAt: "2026-01-01T00:00:00.000Z",
      expiresAt: "2027-01-01T00:00:00.000Z",
      revokedAt: null,
    }],
  };
  writeFileSync(legacyFile, JSON.stringify(legacyData));

  let db;
  try {
    db = openDatabase(databaseFile, legacyFile);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM users").get().count, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM items").get().count, 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM sessions").get().count, 1);
    assert.equal(
      db.prepare("SELECT json_extract(payload, '$.name') AS name FROM items").get().name,
      "Imported item",
    );

    const insertUser = db.prepare(`
      INSERT INTO users (id, email, name, password_hash, role)
      VALUES (?, ?, ?, ?, ?)
    `);
    assert.throws(() => db.transaction(() => {
      insertUser.run("temporary", "temp@example.com", "Temporary", "hash", "user");
      db.prepare(`
        INSERT INTO items (id, owner_id, payload, updated_at, archived_at)
        VALUES (?, ?, ?, ?, ?)
      `).run("orphan", "missing-user", "{}", null, null);
    })());
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM users").get().count, 1);
    assert.deepEqual(db.pragma("foreign_key_check"), []);
    db.close();
    db = null;

    writeFileSync(legacyFile, JSON.stringify({ users: [], items: [], sessions: [] }));
    db = openDatabase(databaseFile, legacyFile);
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM users").get().count, 1);
  } finally {
    db?.close();
    rmSync(directory, { recursive: true, force: true });
  }
});