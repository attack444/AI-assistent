// =============================================================================
//  Action Execution Server (паттерн OpenHands) — работает ВНУТРИ изолированного
//  контейнера. Принимает actions от worker'а и возвращает observations.
//  Контейнер запускается без сети; здесь исполняется недоверенный код.
//
//  ВАЖНО: это исполняется в песочнице (Docker), НЕ на хосте. На VM без Docker
//  worker использует LocalRuntime, и этот сервер не нужен.
// =============================================================================
const express = require("express");
const fs = require("fs/promises");
const path = require("path");
const { verifyHeadless } = require("./verify/headless");

const WORKSPACE = process.env.WORKSPACE || "/workspace";
const PORT = Number(process.env.SANDBOX_PORT || 8099);

const app = express();
app.use(express.json({ limit: "8mb" }));

function safe(rel) {
  const p = path.resolve(WORKSPACE, rel);
  if (!p.startsWith(WORKSPACE)) throw new Error("path traversal");
  return p;
}

app.get("/health", (_req, res) => res.json({ ok: true }));

// Единая точка: action → observation.
app.post("/execute_action", async (req, res) => {
  const a = req.body || {};
  try {
    switch (a.type) {
      case "fs.write": {
        const p = safe(a.path);
        await fs.mkdir(path.dirname(p), { recursive: true });
        await fs.writeFile(p, a.content ?? "", "utf8");
        return res.json({ observation: "ok", path: a.path });
      }
      case "fs.read":
        return res.json({ content: await fs.readFile(safe(a.path), "utf8") });
      case "fs.list": {
        const files = [];
        const walk = async (dir, base = "") => {
          for (const e of await fs.readdir(dir, { withFileTypes: true })) {
            const rel = path.join(base, e.name);
            if (e.isDirectory()) await walk(path.join(dir, e.name), rel);
            else files.push({ path: rel, bytes: (await fs.stat(path.join(dir, e.name))).size });
          }
        };
        await walk(WORKSPACE);
        return res.json({ files });
      }
      case "verify.headless":
        return res.json(await verifyHeadless(safe(a.entry || "index.html"), WORKSPACE));
      default:
        return res.status(400).json({ error: "неизвестный action: " + a.type });
    }
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
});

app.listen(PORT, "0.0.0.0", () => console.log(`[sandbox-runtime] :${PORT} workspace=${WORKSPACE}`));
