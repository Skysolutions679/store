import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import path from "path";
import { fileURLToPath } from "url";
import { openDatabase } from "./database.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 4000;
const JWT_SECRET = process.env.JWT_SECRET || "dev-secret-change-me";
const JWT_ISSUER = "otarafiles-api";
const JWT_AUDIENCE = "otarafiles-client";
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
const LEGACY_DB_FILE = process.env.LEGACY_DB_FILE || process.env.DB_FILE || path.join(__dirname, "..", "db.json");
const DATABASE_FILE = process.env.DATABASE_FILE || path.join(path.dirname(LEGACY_DB_FILE), "otarafiles.sqlite");
const eventClients = new Set();

if (
  process.env.NODE_ENV === "production" &&
  (!process.env.JWT_SECRET || Buffer.byteLength(process.env.JWT_SECRET) < 32)
) {
  throw new Error("JWT_SECRET must be configured with at least 32 bytes in production.");
}

const db = openDatabase(DATABASE_FILE, LEGACY_DB_FILE);

const allowedOrigins = new Set(
  (process.env.CORS_ORIGINS ?? (process.env.NODE_ENV === "production"
    ? ""
    : "http://localhost:8000,http://127.0.0.1:8000"))
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
);

app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false,
}));
app.use(cors({
  origin(origin, callback) {
    callback(null, !origin || allowedOrigins.has(origin));
  },
}));
app.use(express.json({ limit: "8mb" }));
const WEB_ROOT = process.env.WEB_ROOT || path.join(__dirname, "..", "..");
app.use(express.static(WEB_ROOT));

function publishInventoryChange(userId) {
  for (const client of eventClients) {
    if (client.userId === userId) {
      client.response.write("event: inventory\ndata: {\"type\":\"changed\"}\n\n");
    }
  }
}

function itemValidationError(item) {
  if (typeof item.name !== "string" || !item.name.trim() || item.name.length > 200) {
    return "Item name must contain 1 to 200 characters.";
  }
  for (const field of ["description", "category", "location", "condition"]) {
    if (item[field] != null && (typeof item[field] !== "string" || item[field].length > 5000)) {
      return `${field} must be text within the allowed length.`;
    }
  }
  for (const field of ["purchaseCost", "presentValue"]) {
    if (item[field] != null && (!Number.isFinite(Number(item[field])) || Number(item[field]) < 0)) {
      return `${field} must be a non-negative number.`;
    }
  }
  if (item.quantity != null && (!Number.isInteger(Number(item.quantity)) || Number(item.quantity) < 0)) {
    return "quantity must be a non-negative integer.";
  }
  if (item.tags != null && (
    !Array.isArray(item.tags) ||
    item.tags.length > 50 ||
    item.tags.some((tag) => typeof tag !== "string" || tag.length > 60)
  )) {
    return "tags must be an array of at most 50 short text values.";
  }
  if (item.purchaseDate != null && (
    typeof item.purchaseDate !== "string" ||
    Number.isNaN(Date.parse(item.purchaseDate))
  )) {
    return "purchaseDate must be a valid date.";
  }
  if (item.updatedAt != null && Number.isNaN(Date.parse(item.updatedAt))) {
    return "updatedAt must be a valid timestamp.";
  }
  if (item.image != null && (
    typeof item.image !== "string" ||
    item.image.length > 7_000_000 ||
    !(item.image.startsWith("data:image/") || item.image.startsWith("https://"))
  )) {
    return "image must be a supported image URL or a small image data URL.";
  }
  return null;
}

function signToken(user, sessionId) {
  return jwt.sign(
    { id: user.id, email: user.email, role: user.role, sid: sessionId },
    JWT_SECRET,
    {
      algorithm: "HS256",
      audience: JWT_AUDIENCE,
      expiresIn: SESSION_TTL_SECONDS,
      issuer: JWT_ISSUER,
    },
  );
}

function createSession(user) {
  const now = Date.now();
  db.prepare("DELETE FROM sessions WHERE expires_at <= ?")
    .run(new Date(now).toISOString());
  const session = {
    id: randomUUID(),
    userId: user.id,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + SESSION_TTL_SECONDS * 1000).toISOString(),
    revokedAt: null,
  };
  db.prepare(`
    INSERT INTO sessions (id, user_id, created_at, expires_at, revoked_at)
    VALUES (@id, @userId, @createdAt, @expiresAt, @revokedAt)
  `).run({
    id: session.id,
    userId: session.userId,
    createdAt: session.createdAt,
    expiresAt: session.expiresAt,
    revokedAt: session.revokedAt,
  });
  return { ...session, token: signToken(user, session.id) };
}

const createAccount = db.transaction((user) => {
  db.prepare(`
    INSERT INTO users (id, email, name, password_hash, role)
    VALUES (@id, @email, @name, @password, @role)
  `).run(user);
  return createSession(user);
});

function saveItem(item) {
  db.prepare(`
    INSERT INTO items (id, owner_id, payload, updated_at, archived_at)
    VALUES (@id, @ownerId, @payload, @updatedAt, @archivedAt)
    ON CONFLICT(id) DO UPDATE SET
      payload = excluded.payload,
      updated_at = excluded.updated_at,
      archived_at = excluded.archived_at
  `).run({
    id: item.id,
    ownerId: item.ownerId,
    payload: JSON.stringify(item),
    updatedAt: item.updatedAt || null,
    archivedAt: item.archivedAt || null,
  });
}

function authMiddleware(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: "Missing token" });
  try {
    const claims = jwt.verify(token, JWT_SECRET, {
      algorithms: ["HS256"],
      audience: JWT_AUDIENCE,
      issuer: JWT_ISSUER,
    });
    const session = db.prepare(`
      SELECT expires_at, revoked_at FROM sessions
      WHERE id = ? AND user_id = ?
    `).get(claims.sid, claims.id);
    if (
      !session ||
      session.revoked_at ||
      Date.parse(session.expires_at) <= Date.now()
    ) {
      return res.status(401).json({ error: "Invalid or expired session" });
    }
    req.user = claims;
    next();
  } catch {
    res.status(401).json({ error: "Invalid token" });
  }
}

function asyncRoute(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many sign-in attempts. Try again later." },
});

const registrationLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many account creation attempts. Try again later." },
});

app.post("/api/auth/register", registrationLimiter, asyncRoute(async (req, res) => {
  const { email, password, name } = req.body || {};
  const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (
    normalizedEmail.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) ||
    typeof password !== "string" ||
    password.length < 10 ||
    password.length > 256 ||
    typeof name !== "string" ||
    name.length > 120 ||
    !name.trim()
  ) {
    return res.status(400).json({ error: "Provide a valid email, a 10-character password, and a name." });
  }
  const existing = db.prepare("SELECT id FROM users WHERE email = ? COLLATE NOCASE")
    .get(normalizedEmail);
  if (existing) return res.status(409).json({ error: "User already exists" });

  const hashedPassword = await bcrypt.hash(password, 10);
  const user = {
    id: randomUUID(),
    name: name.trim(),
    email: normalizedEmail,
    password: hashedPassword,
    role: "user",
  };
  let session;
  try {
    session = createAccount(user);
  } catch (error) {
    if (error.code === "SQLITE_CONSTRAINT_UNIQUE") {
      return res.status(409).json({ error: "User already exists" });
    }
    throw error;
  }
  res.status(201).json({
    token: session.token,
    user: { id: user.id, name: user.name, email: user.email, role: user.role },
  });
}));

app.post("/api/auth/login", loginLimiter, asyncRoute(async (req, res) => {
  const { email, password } = req.body || {};
  const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (
    !normalizedEmail ||
    normalizedEmail.length > 254 ||
    typeof password !== "string" ||
    password.length > 256
  ) {
    return res.status(400).json({ error: "Email and password are required." });
  }
  const user = db.prepare(`
    SELECT id, name, email, password_hash AS password, role
    FROM users WHERE email = ? COLLATE NOCASE
  `).get(normalizedEmail);
  if (!user) return res.status(401).json({ error: "Invalid credentials" });
  const valid = await bcrypt.compare(password, user.password);
  if (!valid) return res.status(401).json({ error: "Invalid credentials" });
  const session = createSession(user);
  res.json({
    token: session.token,
    user: { id: user.id, name: user.name, email: user.email, role: user.role },
  });
}));

app.post("/api/auth/logout", authMiddleware, asyncRoute(async (req, res) => {
  db.prepare(`
    UPDATE sessions SET revoked_at = ? WHERE id = ? AND user_id = ?
  `).run(new Date().toISOString(), req.user.sid, req.user.id);
  res.status(204).end();
}));

app.get("/api/me", authMiddleware, (req, res) => {
  res.json({ user: req.user });
});

app.get("/api/items", authMiddleware, (req, res) => {
  const rows = db.prepare("SELECT payload FROM items WHERE owner_id = ?")
    .all(req.user.id);
  res.json(rows.map((row) => JSON.parse(row.payload)));
});

app.post("/api/items", authMiddleware, asyncRoute(async (req, res) => {
  const item = req.body || {};
  const validationError = itemValidationError(item);
  if (validationError) return res.status(400).json({ error: validationError });
  const now = new Date().toISOString();
  const savedItem = {
    ...item,
    id: typeof item.id === "string" ? item.id : `item_${Date.now()}`,
    name: item.name.trim(),
    createdAt: item.createdAt || now,
    updatedAt: item.updatedAt || now,
  };
  savedItem.ownerId = req.user.id;
  const upsert = db.transaction(() => {
    const existing = db.prepare("SELECT owner_id FROM items WHERE id = ?")
      .get(savedItem.id);
    if (existing && existing.owner_id !== req.user.id) return { conflict: true };
    saveItem(savedItem);
    return { conflict: false, existed: Boolean(existing) };
  });
  const result = upsert();
  if (result.conflict) {
    return res.status(409).json({ error: "Item ID already exists." });
  }
  publishInventoryChange(req.user.id);
  res.status(result.existed ? 200 : 201).json(savedItem);
}));

app.put("/api/items/:id", authMiddleware, asyncRoute(async (req, res) => {
  const body = req.body || {};
  const validationError = itemValidationError(body);
  if (validationError) return res.status(400).json({ error: validationError });
  const row = db.prepare("SELECT owner_id, payload FROM items WHERE id = ?")
    .get(req.params.id);
  if (row && row.owner_id !== req.user.id) {
    return res.status(404).json({ error: "Item not found" });
  }
  const stored = row ? JSON.parse(row.payload) : null;
  if (
    stored &&
    stored.updatedAt &&
    body.updatedAt &&
    new Date(stored.updatedAt) > new Date(body.updatedAt)
  ) {
    return res.status(409).json({ error: "A newer item version exists.", current: stored });
  }
  const now = new Date().toISOString();
  const existing = stored || {};
  const item = {
    ...existing,
    ...body,
    id: req.params.id,
    ownerId: req.user.id,
    name: body.name.trim(),
    createdAt: existing.createdAt || body.createdAt || now,
    updatedAt: body.updatedAt || now,
    archivedAt: body.archivedAt || null,
  };
  db.transaction(() => saveItem(item))();
  publishInventoryChange(req.user.id);
  res.json(item);
}));

app.delete("/api/items/:id", authMiddleware, asyncRoute(async (req, res) => {
  const row = db.prepare(`
    SELECT payload FROM items WHERE id = ? AND owner_id = ?
  `).get(req.params.id, req.user.id);
  if (!row) return res.status(404).json({ error: "Item not found" });
  const item = JSON.parse(row.payload);
  const body = req.body || {};
  if (
    body.updatedAt &&
    item.updatedAt &&
    new Date(item.updatedAt) > new Date(body.updatedAt)
  ) {
    return res.status(409).json({ error: "A newer item version exists.", current: item });
  }
  item.archivedAt = body.updatedAt || new Date().toISOString();
  item.updatedAt = item.archivedAt;
  db.prepare(`
    UPDATE items SET payload = ?, updated_at = ?, archived_at = ?
    WHERE id = ? AND owner_id = ?
  `).run(JSON.stringify(item), item.updatedAt, item.archivedAt, item.id, req.user.id);
  publishInventoryChange(req.user.id);
  res.status(204).send();
}));

app.get("/api/events", authMiddleware, (req, res) => {
  res.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();
  res.write("retry: 5000\n\n");
  const client = { userId: req.user.id, response: res };
  eventClients.add(client);
  const heartbeat = setInterval(() => res.write(": keepalive\n\n"), 25000);
  req.on("close", () => {
    clearInterval(heartbeat);
    eventClients.delete(client);
  });
});

app.get("*", (req, res) => {
  res.sendFile(path.join(WEB_ROOT, "index.html"));
});

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  console.error("Unhandled request error.", error);
  res.status(500).json({ error: "The request could not be completed." });
});

app.listen(PORT, () => {
  console.log(`OtaraFiles backend running on port ${PORT}`);
});
