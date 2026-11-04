const path = require("path");
const fs = require("fs");
const multer = require("multer");
const prisma = require("../db"); // <- ПРАВИЛЬНЫЙ ПУТЬ

// Настройка multer (хранение в памяти)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if ([".png", ".jpg", ".jpeg", ".webp", ".gif"].includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error("Только изображения (png, jpg, webp, gif). SVG не принимаем из соображений безопасности."));
    }
  }
});

exports.uploadMiddleware = upload.single("image");

exports.handleUpload = async (req, res) => {
  try {
    const projectId = req.params.id;
    if (!req.file) return res.status(400).json({ error: "Файл не загружен" });

    // Проверяем доступ к проекту
    const project = await prisma.project.findFirst({
      where: { id: projectId, ownerId: req.projectOwnerId }
    });
    if (!project) return res.status(403).json({ error: "Нет доступа к проекту" });

    // Определяем папку проекта (внутри контейнера SITES_ROOT = /data/sites)
    const sitesRoot = process.env.SITES_ROOT || "/data/sites";
    const projectDir = path.join(sitesRoot, projectId);
    const imagesDir = path.join(projectDir, "images");

    if (!fs.existsSync(imagesDir)) {
      fs.mkdirSync(imagesDir, { recursive: true });
    }

    // Генерируем безопасное имя
    const ext = path.extname(req.file.originalname).toLowerCase();
    const safeName = "img-" + Date.now() + "-" + Math.random().toString(36).substring(2, 8) + ext;
    const filePath = path.join(imagesDir, safeName);

    fs.writeFileSync(filePath, req.file.buffer);

    // Возвращаем относительный путь (для вставки в HTML) и абсолютный (для превью)
    res.json({
      success: true,
      path: "images/" + safeName,                 // для вставки в код
      url: "/p/" + projectId + "/images/" + safeName // для проверки в превью
    });

  } catch (e) {
    console.error("[upload-image]", e);
    res.status(500).json({ error: e.message || "Ошибка загрузки" });
  }
};
