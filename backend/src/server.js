import express from "express";
import cors from "cors";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { Low } from "lowdb";
import { JSONFile } from "lowdb/node";
import { mkdirSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 4000;
const JWT_SECRET = process.env.JWT_SECRET || "dev-secret-change-me";
const DB_FILE = process.env.DB_FILE || path.join(__dirname, "..", "db.json");
const eventClients = new Set();
mkdirSync(path.dirname(DB_FILE), { recursive: true });

if (process.env.NODE_ENV === "production" && !process.env.JWT_SECRET) {
  throw new Error("JWT_SECRET must be configured in production.");
}

const adapter = new JSONFile(DB_FILE);
const db = new Low(adapter, { users: [], items: [] });

await db.read();
if (!db.data) db.data = { users: [], items: [] };
if (!Array.isArray(db.data.users)) db.data.users = [];
if (!Array.isArray(db.data.items)) db.data.items = [];

app.use(cors());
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

function saveDb() {
  return db.write();
}

function signToken(user) {
  return jwt.sign(
    { id: user.id, email: user.email, role: user.role },
    JWT_SECRET,
    { expiresIn: "7d" },
  );
}

function authMiddleware(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: "Missing token" });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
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

app.post("/api/auth/register", asyncRoute(async (req, res) => {
  const { email, password, name } = req.body || {};
  if (
    typeof email !== "string" ||
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    typeof password !== "string" ||
    password.length < 10 ||
    password.length > 256 ||
    typeof name !== "string" ||
    name.length > 120 ||
    !name.trim()
  ) {
    return res.status(400).json({ error: "Provide a valid email, a 10-character password, and a name." });
  }
  const existing = db.data.users.find(
    (u) => u.email.toLowerCase() === email.toLowerCase(),
  );
  if (existing) return res.status(409).json({ error: "User already exists" });

  const hashedPassword = await bcrypt.hash(password, 10);
  const user = {
    id: `user_${Date.now()}`,
    name: name.trim(),
    email: email.toLowerCase(),
    password: hashedPassword,
    role: "user",
  };
  db.data.users.push(user);
  await saveDb();
  res.json({
    token: signToken(user),
    user: { id: user.id, name: user.name, email: user.email, role: user.role },
  });
}));

app.post("/api/auth/login", asyncRoute(async (req, res) => {
  const { email, password } = req.body || {};
  if (
    typeof email !== "string" ||
    email.length > 254 ||
    typeof password !== "string" ||
    password.length > 256
  ) {
    return res.status(400).json({ error: "Email and password are required." });
  }
  const user = db.data.users.find(
    (u) => u.email.toLowerCase() === email.toLowerCase(),
  );
  if (!user) return res.status(401).json({ error: "Invalid credentials" });
  const valid = await bcrypt.compare(password, user.password);
  if (!valid) return res.status(401).json({ error: "Invalid credentials" });
  res.json({
    token: signToken(user),
    user: { id: user.id, name: user.name, email: user.email, role: user.role },
  });
}));

app.get("/api/me", authMiddleware, (req, res) => {
  res.json({ user: req.user });
});

app.get("/api/items", authMiddleware, (req, res) => {
  res.json(db.data.items.filter((item) => item.ownerId === req.user.id));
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
  const existingIndex = db.data.items.findIndex(
    (stored) => stored.id === savedItem.id && stored.ownerId === req.user.id,
  );
  if (db.data.items.some((stored) => stored.id === savedItem.id) && existingIndex === -1) {
    return res.status(409).json({ error: "Item ID already exists." });
  }
  savedItem.ownerId = req.user.id;
  if (existingIndex >= 0) db.data.items[existingIndex] = savedItem;
  else db.data.items.push(savedItem);
  await saveDb();
  publishInventoryChange(req.user.id);
  res.status(existingIndex >= 0 ? 200 : 201).json(savedItem);
}));

app.put("/api/items/:id", authMiddleware, asyncRoute(async (req, res) => {
  const body = req.body || {};
  const validationError = itemValidationError(body);
  if (validationError) return res.status(400).json({ error: validationError });
  const idx = db.data.items.findIndex(
    (item) => item.id === req.params.id && item.ownerId === req.user.id,
  );
  if (db.data.items.some((item) => item.id === req.params.id) && idx === -1) {
    return res.status(404).json({ error: "Item not found" });
  }
  const stored = idx === -1 ? null : db.data.items[idx];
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
  if (idx === -1) db.data.items.push(item);
  else db.data.items[idx] = item;
  await saveDb();
  publishInventoryChange(req.user.id);
  res.json(item);
}));

app.delete("/api/items/:id", authMiddleware, asyncRoute(async (req, res) => {
  const item = db.data.items.find(
    (stored) => stored.id === req.params.id && stored.ownerId === req.user.id,
  );
  if (!item) return res.status(404).json({ error: "Item not found" });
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
  await saveDb();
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
