// server.mjs — shared booking server.
// Imports the exact booking-rules.mjs module and uses it for every decision,
// including the manager dashboard aggregations (action: "dashboard").
// Durable store: data/store.json, created automatically on first use.
//
// Run:  node server.mjs        (then open http://localhost:3000)

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { solve, DEFAULT_CONFIG } from "./booking-rules.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, "data");
const STORE_FILE = path.join(DATA_DIR, "store.json");
const PUBLIC_DIR = path.join(__dirname, "public");
const PORT = Number(process.env.PORT) || 3000;

// Config used by the server. Defaults are documented in HANDOFF.md.
const CONFIG = { ...DEFAULT_CONFIG };

// ---- durable store (initialized on first use) ----------------------------
function loadState() {
  try {
    const raw = fs.readFileSync(STORE_FILE, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.bookings)) return parsed;
  } catch {
    /* first run or unreadable -> initialize below */
  }
  const initial = { bookings: [], seq: 0 };
  saveState(initial);
  return initial;
}

function saveState(state) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(STORE_FILE, JSON.stringify(state, null, 2));
}

let state = loadState();

// ---- helpers -------------------------------------------------------------
function send(res, status, body, type = "application/json") {
  const payload = type === "application/json" ? JSON.stringify(body) : body;
  res.writeHead(status, { "Content-Type": type });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve) => {
    let data = "";
    req.on("data", (c) => (data += c));
    req.on("end", () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        resolve({});
      }
    });
  });
}

// Read-only actions must not rewrite the durable store.
const MUTATING = new Set(["book", "cancel"]);

function run(input) {
  const result = solve({ config: CONFIG, state, now: new Date().toISOString(), ...input });
  if (result.ok && MUTATING.has(input.action)) {
    state = result.state;
    saveState(state);
  }
  return result;
}

// ---- routes --------------------------------------------------------------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const p = url.pathname;

  if (req.method === "GET" && (p === "/" || p === "/index.html")) {
    const html = fs.readFileSync(path.join(PUBLIC_DIR, "index.html"), "utf8");
    return send(res, 200, html, "text/html; charset=utf-8");
  }

  if (req.method === "GET" && p === "/api/config") {
    return send(res, 200, { ok: true, config: CONFIG });
  }

  if (req.method === "GET" && p === "/api/availability") {
    const date = url.searchParams.get("date");
    const roomId = url.searchParams.get("roomId") || undefined;
    return send(res, 200, run({ action: "availability", date, roomId }));
  }

  if (req.method === "GET" && p === "/api/bookings") {
    const date = url.searchParams.get("date");
    const bookings = state.bookings.filter(
      (b) => b.status !== "cancelled" && (!date || b.date === date)
    );
    return send(res, 200, { ok: true, bookings });
  }

  // Manager dashboard: date-range aggregation computed by booking-rules.mjs.
  if (req.method === "GET" && p === "/api/dashboard") {
    const from = url.searchParams.get("from") || undefined;
    const to = url.searchParams.get("to") || undefined;
    const result = run({ action: "dashboard", from, to });
    return send(res, result.ok ? 200 : 400, result);
  }

  if (req.method === "POST" && p === "/api/book") {
    const body = await readBody(req);
    const result = run({ action: "book", ...body });
    return send(res, result.ok ? 200 : 409, result);
  }

  if (req.method === "POST" && p === "/api/cancel") {
    const body = await readBody(req);
    const result = run({ action: "cancel", ...body });
    return send(res, result.ok ? 200 : 409, result);
  }

  return send(res, 404, { ok: false, error: { code: "NOT_FOUND", message: "no such route" } });
});

server.listen(PORT, () => {
  console.log(`Meeting room booking server running at http://localhost:${PORT}`);
  console.log(`Durable store: ${STORE_FILE}`);
});
