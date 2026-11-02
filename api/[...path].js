const { Readable } = require("node:stream");

const blockedHeaders = new Set([
  "connection",
  "content-encoding",
  "content-length",
  "host",
  "keep-alive",
  "transfer-encoding",
  "upgrade",
]);

module.exports = async function apiProxy(request, response) {
  let apiOrigin;
  try {
    apiOrigin = new URL(process.env.API_ORIGIN);
  } catch {
    return response.status(503).json({ error: "API_ORIGIN must be configured." });
  }
  if (
    apiOrigin.protocol !== "https:" ||
    apiOrigin.pathname !== "/" ||
    apiOrigin.search ||
    apiOrigin.hash ||
    apiOrigin.username ||
    apiOrigin.password
  ) {
    return response.status(503).json({ error: "API_ORIGIN must be an HTTPS origin." });
  }

  const target = new URL(request.url, apiOrigin.origin);
  if (target.origin !== apiOrigin.origin) {
    return response.status(400).json({ error: "Invalid API path." });
  }

  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers || {})) {
    if (blockedHeaders.has(name.toLowerCase()) || value == null) continue;
    headers.set(name, Array.isArray(value) ? value.join(", ") : String(value));
  }

  const method = String(request.method || "GET").toUpperCase();
  let body;
  if (method !== "GET" && method !== "HEAD" && request.body != null) {
    body = typeof request.body === "string" || Buffer.isBuffer(request.body)
      ? request.body
      : JSON.stringify(request.body);
  }

  try {
    const upstream = await fetch(target, { method, headers, body });
    response.status(upstream.status);
    for (const [name, value] of upstream.headers) {
      if (!blockedHeaders.has(name.toLowerCase())) response.setHeader(name, value);
    }
    if (!upstream.body) return response.end();
    return Readable.fromWeb(upstream.body).pipe(response);
  } catch {
    return response.status(502).json({ error: "The account API could not be reached." });
  }
};