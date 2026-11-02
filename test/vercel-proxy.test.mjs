import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { PassThrough } from "node:stream";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const apiProxy = require("../api/[...path].js");

function createResponse() {
  const response = new PassThrough();
  response.statusCode = 200;
  response.headers = {};
  response.output = "";
  response.on("data", (chunk) => { response.output += chunk.toString(); });
  response.status = (statusCode) => {
    response.statusCode = statusCode;
    return response;
  };
  response.setHeader = (name, value) => {
    response.headers[name.toLowerCase()] = value;
  };
  response.json = (value) => {
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify(value));
    return response;
  };
  return response;
}

test("Vercel proxy forwards API requests and reports missing configuration", async () => {
  const originalOrigin = process.env.API_ORIGIN;
  const originalFetch = globalThis.fetch;
  const response = createResponse();
  const finished = new Promise((resolve) => response.once("finish", resolve));
  let upstreamUrl;
  let upstreamOptions;

  process.env.API_ORIGIN = "https://api.example.com";
  globalThis.fetch = async (url, options) => {
    upstreamUrl = String(url);
    upstreamOptions = options;
    return new Response(JSON.stringify({ token: "issued" }), {
      status: 201,
      headers: { "content-type": "application/json" },
    });
  };

  try {
    await apiProxy({
      url: "/api/auth/register?source=web",
      method: "POST",
      headers: {
        authorization: "Bearer existing-token",
        "content-type": "application/json",
        host: "store.example.com",
      },
      body: { email: "person@example.com", password: "0123456789", name: "Person" },
    }, response);
    await finished;
    assert.equal(response.statusCode, 201);
    assert.equal(upstreamUrl, "https://api.example.com/api/auth/register?source=web");
    assert.equal(upstreamOptions.headers.get("authorization"), "Bearer existing-token");
    assert.deepEqual(JSON.parse(upstreamOptions.body), {
      email: "person@example.com",
      password: "0123456789",
      name: "Person",
    });
    assert.deepEqual(JSON.parse(response.output), { token: "issued" });

    delete process.env.API_ORIGIN;
    const missingConfigResponse = createResponse();
    const missingConfigFinished = new Promise((resolve) => missingConfigResponse.once("finish", resolve));
    await apiProxy({ url: "/api/auth/register", method: "POST", headers: {}, body: {} }, missingConfigResponse);
    await missingConfigFinished;
    assert.equal(missingConfigResponse.statusCode, 503);
    assert.match(missingConfigResponse.output, /API_ORIGIN must be configured/);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalOrigin === undefined) delete process.env.API_ORIGIN;
    else process.env.API_ORIGIN = originalOrigin;
  }
});