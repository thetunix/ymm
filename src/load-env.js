"use strict";

// Minimal .env loader with no external dependency. Existing environment
// variables always win, which keeps production/service configuration safe.
const fs = require("fs");
const path = require("path");

module.exports = function loadEnv(file = path.join(__dirname, "..", ".env")) {
  let source;
  try { source = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""); }
  catch (error) {
    if (error && error.code === "ENOENT") return;
    throw error;
  }

  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const normalized = line.startsWith("export ") ? line.slice(7).trim() : line;
    const separator = normalized.indexOf("=");
    if (separator < 1) continue;

    const key = normalized.slice(0, separator).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || process.env[key] !== undefined) continue;

    let value = normalized.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      const quote = value[0];
      value = value.slice(1, -1);
      if (quote === '"') value = value.replace(/\\n/g, "\n").replace(/\\r/g, "\r").replace(/\\t/g, "\t").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
    }
    process.env[key] = value;
  }
};
