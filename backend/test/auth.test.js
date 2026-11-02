import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

const tempDir = mkdtempSync(path.join(tmpdir(), "otarafiles-auth-test-"));
const backendDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
let server;
let apiBase;

async function availablePort() {
  const probe = createServer();
  await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

async function postAuth(endpoint, payload, origin) {
  return fetch(`${apiBase}/auth/${endpoint}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(origin ? { origin } : {}),
    },
    body: JSON.stringify(payload),
  });
}

before(async () => {
  const port = await availablePort();
  apiBase = `http://127.0.0.1:${port}/api`;
  server = spawn(process.execPath, ["src/server.js"], {
    cwd: backendDir,
    env: {
      ...process.env,
      NODE_ENV: "test",
      PORT: String(port),
      DB_FILE: path.join(tempDir, "db.json"),
      CORS_ORIGINS: "https://allowed.example",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let output = "";
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`API startup timed out: ${output}`)), 10000);
    server.stdout.on("data", (chunk) => {
      output += chunk;
      if (output.includes("running on port")) {
        clearTimeout(timer);
        resolve();
      }
    });
    server.stderr.on("data", (chunk) => { output += chunk; });
    server.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    server.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`API exited with ${code}: ${output}`));
    });
  });
});

after(async () => {
  if (server && server.exitCode === null) {
    const exited = once(server, "exit");
    server.kill("SIGTERM");
    await exited;
  }
  rmSync(tempDir, { recursive: true, force: true });
});

test("account auth enforces identity, token, origin, headers, and rate limits", async () => {
  const register = await postAuth("register", {
    email: "  Test@Example.com ",
    password: "0123456789",
    name: "Tester",
  }, "https://allowed.example");
  assert.equal(register.status, 201);
  assert.equal(register.headers.get("access-control-allow-origin"), "https://allowed.example");
  assert.equal(register.headers.get("x-content-type-options"), "nosniff");

  const duplicate = await postAuth("register", {
    email: "test@example.COM",
    password: "0123456789",
    name: "Tester",
  });
  assert.equal(duplicate.status, 409);

  const secondRegistration = await postAuth("register", {
    email: "second@example.com",
    password: "0123456789",
    name: "Second User",
  });
  assert.equal(secondRegistration.status, 201);
  const { token: secondToken } = await secondRegistration.json();

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const invalid = await postAuth("register", {
      email: "invalid",
      password: "0123456789",
      name: "Tester",
    });
    assert.equal(invalid.status, 400);
    await invalid.arrayBuffer();
  }
  const limitedRegistration = await postAuth("register", {
    email: "another@example.com",
    password: "0123456789",
    name: "Tester",
  });
  assert.equal(limitedRegistration.status, 429);

  const login = await postAuth("login", {
    email: " TEST@example.COM ",
    password: "0123456789",
  });
  assert.equal(login.status, 200);
  const { token, user } = await login.json();
  assert.equal(user.email, "test@example.com");

  const profile = await fetch(`${apiBase}/me`, {
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(profile.status, 200);

  const createdAt = new Date(Date.now() - 1000).toISOString();
  const itemPayload = {
    id: "sqlite-item-1",
    name: "Transactional item",
    quantity: 2,
    createdAt,
    updatedAt: createdAt,
  };
  const createItem = await fetch(`${apiBase}/items`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(itemPayload),
  });
  assert.equal(createItem.status, 201);
  assert.equal((await createItem.json()).ownerId, user.id);

  const otherUsersItems = await fetch(`${apiBase}/items`, {
    headers: { authorization: `Bearer ${secondToken}` },
  });
  assert.deepEqual(await otherUsersItems.json(), []);
  const crossOwnerUpdate = await fetch(`${apiBase}/items/sqlite-item-1`, {
    method: "PUT",
    headers: {
      authorization: `Bearer ${secondToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ ...itemPayload, name: "Overwritten" }),
  });
  assert.equal(crossOwnerUpdate.status, 404);

  const updatedAt = new Date().toISOString();
  const updateItem = await fetch(`${apiBase}/items/sqlite-item-1`, {
    method: "PUT",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ ...itemPayload, name: "Updated item", quantity: 3, updatedAt }),
  });
  assert.equal(updateItem.status, 200);
  assert.equal((await updateItem.json()).quantity, 3);

  const archiveItem = await fetch(`${apiBase}/items/sqlite-item-1`, {
    method: "DELETE",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ updatedAt }),
  });
  assert.equal(archiveItem.status, 204);
  const archivedItems = await fetch(`${apiBase}/items`, {
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal((await archivedItems.json())[0].archivedAt, updatedAt);

  const missingToken = await fetch(`${apiBase}/me`);
  assert.equal(missingToken.status, 401);

  const untrustedOrigin = await fetch(`${apiBase}/me`, {
    headers: {
      authorization: `Bearer ${token}`,
      origin: "https://untrusted.example",
    },
  });
  assert.equal(untrustedOrigin.headers.get("access-control-allow-origin"), null);

  for (let attempt = 0; attempt < 9; attempt += 1) {
    const response = await postAuth("login", {
      email: "test@example.com",
      password: "incorrect",
    });
    await response.arrayBuffer();
  }
  const limited = await postAuth("login", {
    email: "test@example.com",
    password: "incorrect",
  });
  assert.equal(limited.status, 429);

  const logout = await fetch(`${apiBase}/auth/logout`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(logout.status, 204);
  const revokedProfile = await fetch(`${apiBase}/me`, {
    headers: { authorization: `Bearer ${token}` },
  });
  assert.equal(revokedProfile.status, 401);

  const persistedDb = new Database(path.join(tempDir, "otarafiles.sqlite"), {
    readonly: true,
  });
  assert.ok(persistedDb.prepare(`
    SELECT id FROM sessions WHERE user_id = ? AND revoked_at IS NOT NULL
  `).get(user.id));
  persistedDb.close();
});

test("production refuses a weak JWT secret", () => {
  const result = spawnSync(process.execPath, ["src/server.js"], {
    cwd: backendDir,
    encoding: "utf8",
    env: {
      ...process.env,
      NODE_ENV: "production",
      JWT_SECRET: "too-short",
      DB_FILE: path.join(tempDir, "production-check", "db.json"),
    },
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /JWT_SECRET must be configured with at least 32 bytes/);
});