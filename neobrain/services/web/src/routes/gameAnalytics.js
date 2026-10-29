// =============================================================================
//  Приём анонимной игровой аналитики (Океан 2048 и другие игры).
//
//  POST /api/game/events  { name, platform, player, session, v, mode, level, score, ... }
//
//  Персональных данных нет: имя события, площадка, анонимный id игрока
//  (localStorage), id запуска и игровые параметры. CORS открыт, чтобы работали
//  сборки на порталах (CrazyGames, Яндекс), которые хостятся не на 5mb2.ru.
// =============================================================================
const express = require("express");
const crypto = require("node:crypto");
const prisma = require("../db");

const router = express.Router();

const KNOWN_EVENTS = new Set([
    "app_open", "game_start", "level_start", "level_win", "level_fail",
    "level_restart", "level_complete", "revive", "tutorial_complete",
    "daily_claim", "daily_puzzle_start", "shop_open", "shop_buy", "chest_open",
    "purchase_start", "purchase_success", "share",
]);

// Простой лимит: не больше 120 событий в минуту с одного IP.
const buckets = new Map();
function limited(ip) {
    const now = Date.now();
    const b = buckets.get(ip);
    if (!b || now > b.reset) {
        buckets.set(ip, { count: 1, reset: now + 60000 });
        if (buckets.size > 5000) buckets.clear();
        return false;
    }
    b.count += 1;
    return b.count > 120;
}

router.use((req, res, next) => {
    res.set("Access-Control-Allow-Origin", "*");
    res.set("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.set("Access-Control-Allow-Headers", "Content-Type");
    res.set("Access-Control-Max-Age", "86400");
    if (req.method === "OPTIONS") return res.status(204).end();
    next();
});

router.post("/events", async (req, res) => {
    try {
        if (limited(req.ip || "unknown")) return res.status(429).json({ ok: false });
        const b = req.body || {};
        const name = String(b.name || "").slice(0, 40);
        if (!KNOWN_EVENTS.has(name)) return res.status(400).json({ ok: false });

        const platform = String(b.platform || "web").slice(0, 20);
        const player = b.player ? String(b.player).slice(0, 48) : null;
        const session = b.session ? String(b.session).slice(0, 48) : null;
        const version = b.v ? String(b.v).slice(0, 20) : null;
        const mode = b.mode ? String(b.mode).slice(0, 24) : null;
        const level = Number.isFinite(Number(b.level)) ? Math.trunc(Number(b.level)) : null;
        const score = Number.isFinite(Number(b.score)) ? Math.trunc(Number(b.score)) : null;

        // Всё остальное — в jsonb, чтобы не терять параметры новых событий.
        const known = new Set(["name", "platform", "player", "session", "v", "mode", "level", "score"]);
        const extra = {};
        for (const [k, v] of Object.entries(b)) {
            if (!known.has(k) && typeof v !== "object") extra[k] = v;
        }

        await prisma.$executeRawUnsafe(
            `INSERT INTO game_events
                (id, name, platform, player, session, version, mode, level, score, params, created_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb, NOW())`,
            crypto.randomUUID(), name, platform, player, session, version, mode, level, score, JSON.stringify(extra)
        );
        res.status(204).end();
    } catch (err) {
        console.error("[game-events] ошибка записи:", err.message);
        res.status(500).json({ ok: false });
    }
});

module.exports = router;
