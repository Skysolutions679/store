"use strict";

const DB_KEY = "otarafiles_inventory";
const USER_KEY = "otarafiles_user";
const TOKEN_KEY = "otarafiles_token";
const API_BASE =
  window.OTARAFILES_API_BASE ||
  (location.hostname === "localhost" && location.port === "8000"
    ? "http://localhost:4000/api"
    : "/api");
const IDB_NAME = "otarafiles";
const IDB_VERSION = 2;
const DB_STORES = { items: "items", queue: "writeQueue", conflicts: "conflicts" };
let inventoryDb;
let syncInProgress = false;
let realtimeActive = false;
let memoryCache = null;
const imageCache = new Map();

function getCurrentUserId() {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY) || "{}").id || "local-guest";
  } catch (error) {
    console.error("Saved account identity could not be read.", error);
    return "local-guest";
  }
}

function openInventoryDb() {
  if (inventoryDb) return inventoryDb;
  inventoryDb = new Promise((resolve, reject) => {
    const request = indexedDB.open(IDB_NAME, IDB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(DB_STORES.items)) {
        db.createObjectStore(DB_STORES.items, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(DB_STORES.queue)) {
        const queue = db.createObjectStore(DB_STORES.queue, { keyPath: "id" });
        queue.createIndex("createdAt", "createdAt");
      }
      if (!db.objectStoreNames.contains(DB_STORES.conflicts)) {
        db.createObjectStore(DB_STORES.conflicts, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return inventoryDb;
}

function storeRequest(storeName, mode, operation) {
  return openInventoryDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const transaction = db.transaction(storeName, mode);
        const request = operation(transaction.objectStore(storeName));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
        transaction.onabort = () =>
          reject(transaction.error || new Error("Local database transaction failed."));
      }),
  );
}

function idbGetAll(storeName) {
  return storeRequest(storeName, "readonly", (store) => store.getAll());
}

function dbLoad() {
  let items;
  try {
    const raw = localStorage.getItem(DB_KEY);
    items = Array.isArray(memoryCache) ? memoryCache : raw ? JSON.parse(raw) : null;
  } catch (error) {
    console.warn("Using the in-memory cache; localStorage is unavailable.", error);
    items = memoryCache;
  }
  if (!Array.isArray(items)) return null;
  const ownerId = getCurrentUserId();
  return items.filter((item) => !item.ownerId || item.ownerId === ownerId);
}

function dbSave(items) {
  const ownerId = getCurrentUserId();
  const withoutImages = items
    .filter((item) => !item.ownerId || item.ownerId === ownerId)
    .map(({ image, ...item }) => ({ ...item, ownerId }));
  memoryCache = withoutImages;
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(withoutImages));
  } catch (error) {
    console.warn("Inventory metadata is available from IndexedDB for this session.", error);
  }
}

function setSyncState(state, pendingCount) {
  const indicator = document.getElementById("sync-status");
  if (!indicator) return;
  const labels = {
    synced: "All changes synced",
    offline: pendingCount
      ? `Offline · ${pendingCount} change${pendingCount === 1 ? "" : "s"} saved`
      : "Offline · saved on this device",
    pending: `${pendingCount || 1} change${pendingCount === 1 ? "" : "s"} waiting to sync`,
    syncing: "Syncing changes",
    error: "Sync needs attention",
    local: pendingCount
      ? `Local-only · ${pendingCount} change${pendingCount === 1 ? "" : "s"} not synced`
      : "Local-only workspace",
  };
  indicator.dataset.state = state;
  indicator.textContent = labels[state] || labels.error;
  indicator.setAttribute("role", "status");
  indicator.setAttribute("aria-live", "polite");
}

function dispatchDataReady() {
  window.dispatchEvent(new CustomEvent("otarafiles:data-ready"));
}

function recordSnapshot(kind, payload) {
  const key = `otarafiles_audit_${getCurrentUserId()}`;
  try {
    const existing = JSON.parse(localStorage.getItem(key) || "[]");
    const entry = { kind, ...payload, createdAt: new Date().toISOString() };
    if (entry.image) delete entry.image;
    if (entry.updates?.image) delete entry.updates.image;
    if (entry.local?.image) delete entry.local.image;
    if (entry.remote?.image) delete entry.remote.image;
    localStorage.setItem(key, JSON.stringify([entry, ...existing].slice(0, 200)));
    return entry;
  } catch (error) {
    console.error("Could not record the local audit entry.", error);
    return null;
  }
}

async function enqueueMutation(operation, itemId, payload) {
  const entry = {
    id: generateId(),
    ownerId: getCurrentUserId(),
    operation,
    itemId,
    payload,
    createdAt: new Date().toISOString(),
  };
  await storeRequest(DB_STORES.queue, "readwrite", (store) => store.put(entry));
  if ("serviceWorker" in navigator && "SyncManager" in window) {
    try {
      const registration = await navigator.serviceWorker.ready;
      await registration.sync.register("otarafiles-sync");
    } catch (error) {
      console.warn("Background Sync is unavailable; changes will retry on reconnect or app startup.", error);
    }
  }
  const pending = (await idbGetAll(DB_STORES.queue))
    .filter((mutation) => mutation.ownerId === getCurrentUserId());
  setSyncState(navigator.onLine ? "pending" : "offline", pending.length);
  if (navigator.onLine) void flushWriteQueue();
}

async function getAccessToken() {
  const token = localStorage.getItem(TOKEN_KEY);
  return token && !token.startsWith("local-") ? token : null;
}

async function flushWriteQueue() {
  if (syncInProgress || !navigator.onLine) return false;
  const token = await getAccessToken();
  if (!token) {
    const pending = (await idbGetAll(DB_STORES.queue).catch(() => []))
      .filter((entry) => entry.ownerId === getCurrentUserId());
    setSyncState("local", pending.length);
    return false;
  }

  syncInProgress = true;
  setSyncState("syncing");
  try {
    const entries = (await idbGetAll(DB_STORES.queue))
      .filter((entry) => entry.ownerId === getCurrentUserId())
      .sort(
      (a, b) => a.createdAt.localeCompare(b.createdAt),
    );
    for (const entry of entries) {
      const method = entry.operation === "delete" ? "DELETE" : "PUT";
      const response = await fetch(`${API_BASE}/items/${encodeURIComponent(entry.itemId)}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(entry.payload ? { "Content-Type": "application/json" } : {}),
        },
        ...(entry.payload ? { body: JSON.stringify(entry.payload) } : {}),
      });
      if (response.status === 409) {
        const result = await response.json();
        if (!result.current || result.current.id !== entry.itemId) {
          throw new Error("The server returned an invalid conflict response.");
        }
        const conflict = {
          id: generateId(),
          ownerId: getCurrentUserId(),
          itemId: entry.itemId,
          local: entry.payload,
          remote: result.current,
          resolution: "server-latest",
          createdAt: new Date().toISOString(),
        };
        await storeRequest(DB_STORES.conflicts, "readwrite", (store) => store.put(conflict));
        await storeRequest(DB_STORES.items, "readwrite", (store) => store.put(result.current));
        await storeRequest(DB_STORES.queue, "readwrite", (store) => store.delete(entry.id));
        if (result.current.image) imageCache.set(entry.itemId, result.current.image);
        else imageCache.delete(entry.itemId);
        recordSnapshot("sync-conflict", conflict);
        dbSave(await idbGetAll(DB_STORES.items));
        dispatchDataReady();
        showToast?.("A newer server edit was kept while syncing.", "error");
        continue;
      }
      if (!response.ok) {
        if (response.status === 401) {
          setSyncState("error");
          return false;
        }
        throw new Error(`Sync failed with status ${response.status}.`);
      }
      await storeRequest(DB_STORES.queue, "readwrite", (store) => store.delete(entry.id));
    }
    setSyncState("synced", 0);
    await pullRemoteItems(token);
    return true;
  } catch (error) {
    console.error("Inventory sync failed; queued changes will be retried.", error);
    const remaining = await idbGetAll(DB_STORES.queue).catch(() => []);
    setSyncState("pending", remaining.length);
    return false;
  } finally {
    syncInProgress = false;
  }
}

async function pullRemoteItems(token) {
  const response = await fetch(`${API_BASE}/items`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error(`Could not refresh inventory (${response.status}).`);
  const remoteItems = await response.json();
  if (!Array.isArray(remoteItems)) throw new Error("The inventory API returned invalid data.");

  const queued = await idbGetAll(DB_STORES.queue);
  const protectedIds = new Set(queued.map((entry) => entry.itemId));
  const ownerId = getCurrentUserId();
  const ownedRemote = remoteItems.filter((item) => item.ownerId === ownerId);
  const current = (await idbGetAll(DB_STORES.items))
    .filter((item) => item.ownerId === ownerId);
  const merged = new Map(ownedRemote.map((item) => [item.id, item]));
  current.forEach((item) => {
    if (protectedIds.has(item.id)) {
      merged.set(item.id, item);
      return;
    }
    const remote = merged.get(item.id);
    if (!remote || new Date(item.updatedAt || item.createdAt || 0) >
      new Date(remote.updatedAt || remote.createdAt || 0)) {
      merged.set(item.id, item);
    }
  });
  const allItems = [...merged.values()];
  allItems.forEach((item) => {
    if (item.image) imageCache.set(item.id, item.image);
    else imageCache.delete(item.id);
  });
  for (const item of allItems) {
    await storeRequest(DB_STORES.items, "readwrite", (store) => store.put(item));
  }
  dbSave(allItems);
  dispatchDataReady();
}

async function dbSyncFromApi() {
  const token = await getAccessToken();
  if (!token) {
    const pending = (await idbGetAll(DB_STORES.queue).catch(() => []))
      .filter((entry) => entry.ownerId === getCurrentUserId());
    setSyncState(navigator.onLine ? "local" : "offline", pending.length);
    return false;
  }
  return flushWriteQueue();
}

async function startRealtimeSync() {
  if (realtimeActive) return;
  const token = await getAccessToken();
  if (!token || !navigator.onLine || !window.fetch) return;
  realtimeActive = true;
  try {
    const response = await fetch(`${API_BASE}/events`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "text/event-stream" },
    });
    if (!response.ok || !response.body) return;
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (navigator.onLine) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const messages = buffer.split("\n\n");
      buffer = messages.pop() || "";
      for (const message of messages) {
        if (message.startsWith("event: inventory")) {
          await pullRemoteItems(token);
        }
      }
    }
  } catch (error) {
    console.warn("Realtime inventory feed disconnected.", error);
  } finally {
    realtimeActive = false;
    if (navigator.onLine && token) {
      window.setTimeout(() => void startRealtimeSync(), 5000);
    }
  }
}

async function dbInit() {
  try {
    const ownerId = getCurrentUserId();
    let items = await idbGetAll(DB_STORES.items);
    const unownedItems = items.filter((item) => !item.ownerId);
    for (const item of unownedItems) {
      item.ownerId = ownerId;
      await storeRequest(DB_STORES.items, "readwrite", (store) => store.put(item));
    }
    items = (await idbGetAll(DB_STORES.items)).filter((item) => item.ownerId === ownerId);
    const queue = await idbGetAll(DB_STORES.queue);
    for (const entry of queue.filter((mutation) => !mutation.ownerId)) {
      entry.ownerId = ownerId;
      await storeRequest(DB_STORES.queue, "readwrite", (store) => store.put(entry));
    }
    if (!items.length) {
      const legacyItems = dbLoad();
      if (Array.isArray(legacyItems) && legacyItems.length) {
        for (const item of legacyItems) {
          await storeRequest(DB_STORES.items, "readwrite", (store) =>
            store.put({ ...item, ownerId }),
          );
        }
      }
    }
    const storedItems = (await idbGetAll(DB_STORES.items))
      .filter((item) => item.ownerId === ownerId);
    storedItems.forEach((item) => {
      if (item.image) imageCache.set(item.id, item.image);
    });
    dbSave(storedItems);
    dispatchDataReady();
    if (navigator.onLine) {
      await dbSyncFromApi();
      void startRealtimeSync();
    } else {
      const pending = (await idbGetAll(DB_STORES.queue))
        .filter((entry) => entry.ownerId === ownerId);
      setSyncState("offline", pending.length);
    }
  } catch (error) {
    console.error("IndexedDB initialization failed.", error);
    setSyncState("error");
    showToast?.("Local database could not be opened. Check browser storage settings.", "error");
  }
}

function dbGetAll() {
  return (dbLoad() || [])
    .filter((item) => !item.archivedAt)
    .map((item) => ({ ...item, image: imageCache.get(item.id) || item.image || null }));
}

function dbGet(id) {
  return dbGetAll().find((item) => item.id === id) || null;
}

async function dbAdd(item) {
  const now = new Date().toISOString();
  const record = {
    ...item,
    id: item.id || generateId(),
    ownerId: getCurrentUserId(),
    updatedAt: now,
  };
  if (record.image) imageCache.set(record.id, record.image);
  const items = dbLoad() || [];
  items.unshift(record);
  dbSave(items);
  recordSnapshot("item-created", record);
  try {
    await storeRequest(DB_STORES.items, "readwrite", (store) => store.put(record));
    await enqueueMutation("upsert", record.id, record);
    return record;
  } catch (error) {
    console.error("Could not persist the new item locally.", error);
    setSyncState("error");
    return null;
  }
}

async function dbUpdate(id, updates) {
  const items = dbLoad() || [];
  const index = items.findIndex((item) => item.id === id);
  if (index === -1) return false;
  const record = {
    ...items[index],
    image: imageCache.get(id) || items[index].image || null,
    ...updates,
    id,
    updatedAt: new Date().toISOString(),
  };
  if (record.image) imageCache.set(id, record.image);
  else imageCache.delete(id);
  items[index] = record;
  dbSave(items);
  recordSnapshot("item-updated", { id, updates });
  try {
    await storeRequest(DB_STORES.items, "readwrite", (store) => store.put(record));
    await enqueueMutation("upsert", id, record);
    return true;
  } catch (error) {
    console.error("Could not persist the item update locally.", error);
    setSyncState("error");
    return false;
  }
}

async function dbDelete(id) {
  const items = dbLoad() || [];
  const index = items.findIndex((item) => item.id === id);
  if (index === -1) return false;
  const record = {
    ...items[index],
    image: imageCache.get(id) || items[index].image || null,
    archivedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  items[index] = record;
  dbSave(items);
  recordSnapshot("item-archived", { id });
  try {
    await storeRequest(DB_STORES.items, "readwrite", (store) => store.put(record));
    await enqueueMutation("delete", id, record);
    return true;
  } catch (error) {
    console.error("Could not archive the item locally.", error);
    setSyncState("error");
    return false;
  }
}

function dbCategories() {
  return [...new Set(dbGetAll().map((item) => item.category))]
    .filter(Boolean)
    .sort();
}

function generateId() {
  return `item_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

function fmtCurrency(value) {
  return `KSh ${Number(value || 0).toLocaleString("en-KE", { maximumFractionDigits: 0 })}`;
}

function calcChange(cost, value) {
  const purchaseCost = Number(cost) || 0;
  const presentValue = Number(value) || 0;
  if (!purchaseCost) return { pct: 0, diff: 0, dir: "flat" };
  const diff = presentValue - purchaseCost;
  const pct = ((diff / purchaseCost) * 100).toFixed(1);
  return { pct, diff, dir: diff > 0 ? "up" : diff < 0 ? "down" : "flat" };
}

function fmtDate(value) {
  if (!value) return "—";
  const date = new Date(`${value.slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

window.addEventListener("online", () => {
  setSyncState("syncing");
  void dbSyncFromApi();
});
window.addEventListener("offline", async () => {
  const pending = (await idbGetAll(DB_STORES.queue).catch(() => []))
    .filter((entry) => entry.ownerId === getCurrentUserId());
  setSyncState("offline", pending.length);
});
window.addEventListener("DOMContentLoaded", () => void dbInit());
