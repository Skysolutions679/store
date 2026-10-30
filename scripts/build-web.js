"use strict";

const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const output = path.join(root, "www");
const files = [
  "index.html",
  "auth.html",
  "inventory.html",
  "add-item.html",
  "analytics.html",
  "reports.html",
  "style.css",
  "app.js",
  "data.js",
  "dashboard.js",
  "inventory.js",
  "add-item.js",
  "analytics.js",
  "reports.js",
  "manifest.json",
  "service-worker.js",
];

fs.mkdirSync(output, { recursive: true });
fs.mkdirSync(path.join(output, "icons"), { recursive: true });
for (const file of files) {
  fs.copyFileSync(path.join(root, file), path.join(output, file));
}
fs.copyFileSync(path.join(root, "icons", "icon.svg"), path.join(output, "icons", "icon.svg"));
fs.writeFileSync(
  path.join(output, "config.js"),
  `window.OTARAFILES_API_BASE = ${JSON.stringify(process.env.OTARAFILES_API_BASE || "")};\n`,
);
console.log(`Web client built in ${path.relative(root, output)}.`);
