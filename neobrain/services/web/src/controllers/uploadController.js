// =============================================================================
//  ЗАГРУЗКА ФАЙЛОВ (обложки игр + билды .apk/.ipa) через multer.
//  Только для админа. Файлы уходят на общий volume UPLOADS_ROOT, который
//  express.static отдаёт по /uploads/* (см. app.js) — тот же паттерн, что
//  уже используется для опубликованных проектов (/p/<id>/, см. SITES_ROOT).
// =============================================================================
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const multer = require("multer");

const UPLOADS_ROOT = process.env.UPLOADS_ROOT || "/data/uploads";
fs.mkdirSync(UPLOADS_ROOT, { recursive: true });

const ALLOWED_EXT = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".apk", ".ipa"]);
const MAX_SIZE_BYTES = 200 * 1024 * 1024; // 200 MB — с запасом под APK

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_ROOT),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeBase = path
      .basename(file.originalname, ext)
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .slice(0, 60);
    const unique = crypto.randomBytes(6).toString("hex");
    cb(null, `${Date.now()}-${unique}-${safeBase}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_SIZE_BYTES },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXT.has(ext)) {
      return cb(new Error(`Недопустимый тип файла: ${ext || "(без расширения)"}`));
    }
    cb(null, true);
  },
}).single("file");

// Оборачиваем multer в промис, чтобы отдать понятную JSON-ошибку вместо
// стандартного HTML-краша Express на MulterError.
function handleUpload(req, res) {
  upload(req, res, (err) => {
    if (err) {
      return res.status(400).json({ error: err.message || "Не удалось загрузить файл" });
    }
    if (!req.file) {
      return res.status(400).json({ error: "Файл не найден в запросе (поле 'file')" });
    }
    res.json({
      ok: true,
      url: `/uploads/${req.file.filename}`,
      filename: req.file.filename,
      originalName: req.file.originalname,
      size: req.file.size,
    });
  });
}

module.exports = { handleUpload, UPLOADS_ROOT };
