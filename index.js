const express = require("express");
const cors = require("cors");
const Database = require("better-sqlite3");
const { createHash } = require("crypto");

const app = express();
const PORT = process.env.PORT || 3000;
const DB_PATH = process.env.DB_PATH || "/data/helm-sync.db";

// --- Database setup ---
const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL");
db.exec(`
  CREATE TABLE IF NOT EXISTS layouts (
    key TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    updated_at TEXT DEFAULT (datetime('now'))
  )
`);

const getLayout = db.prepare("SELECT data, updated_at FROM layouts WHERE key = ?");
const upsertLayout = db.prepare(`
  INSERT INTO layouts (key, data, updated_at)
  VALUES (?, ?, datetime('now'))
  ON CONFLICT(key) DO UPDATE SET data = excluded.data, updated_at = datetime('now')
`);

// --- Middleware ---
app.use(cors());
app.use(express.json({ limit: "1mb" }));

// --- Health check ---
app.get("/health", (_req, res) => {
  res.json({ ok: true, service: "helm-sync" });
});

// --- Get layout by sync key ---
app.get("/api/layout/:key", (req, res) => {
  const row = getLayout.get(req.params.key);
  if (!row) return res.status(404).json({ error: "not_found" });

  try {
    res.json({ layout: JSON.parse(row.data), updatedAt: row.updated_at });
  } catch {
    res.json({ layout: row.data, updatedAt: row.updated_at });
  }
});

// --- Save layout by sync key ---
app.put("/api/layout/:key", (req, res) => {
  const { layout } = req.body;
  if (!layout) return res.status(400).json({ error: "missing layout" });

  const data = typeof layout === "string" ? layout : JSON.stringify(layout);
  if (data.length > 500_000) return res.status(413).json({ error: "layout too large" });

  upsertLayout.run(req.params.key, data);
  res.json({ ok: true });
});

// --- Generate sync key from gateway URL ---
app.post("/api/key", (req, res) => {
  const { gatewayUrl } = req.body;
  if (!gatewayUrl) return res.status(400).json({ error: "missing gatewayUrl" });

  const key = createHash("sha256").update(gatewayUrl).digest("hex").slice(0, 16);
  res.json({ key });
});

// --- Start ---
app.listen(PORT, "0.0.0.0", () => {
  console.log(`helm-sync listening on port ${PORT}`);
});
