import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const workerSource = await readFile(new URL("../cloudflare-worker.js", import.meta.url), "utf8");
const { default: worker } = await import(
  `data:text/javascript;base64,${Buffer.from(workerSource).toString("base64")}`
);

test("Cloudflare Worker proxies APIs and serves configured assets", async () => {
  const originalFetch = globalThis.fetch;
  let upstreamRequest;
  globalThis.fetch = async (request) => {
    upstreamRequest = request;
    return new Response("proxied");
  };

  try {
    const apiResponse = await worker.fetch(new Request(
      "https://store.example/api/items?q=1",
      { headers: { authorization: "Bearer token" } },
    ), { API_ORIGIN: "https://api.example.com" });
    assert.equal(apiResponse.status, 200);
    assert.equal(upstreamRequest.url, "https://api.example.com/api/items?q=1");
    assert.equal(upstreamRequest.headers.get("authorization"), "Bearer token");

    const assetResponse = await worker.fetch(
      new Request("https://store.example/inventory.html"),
      { ASSETS: { fetch: async (request) => new Response(new URL(request.url).pathname) } },
    );
    assert.equal(await assetResponse.text(), "/inventory.html");

    const missingApiOrigin = await worker.fetch(
      new Request("https://store.example/api/me"),
      {},
    );
    assert.equal(missingApiOrigin.status, 503);

    const insecureApiOrigin = await worker.fetch(
      new Request("https://store.example/api/me"),
      { API_ORIGIN: "http://api.example.com" },
    );
    assert.equal(insecureApiOrigin.status, 503);
  } finally {
    globalThis.fetch = originalFetch;
  }
});