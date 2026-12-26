// =============================================================================
//  VISION: изображения как content-части для провайдера (deepseek-flash).
//
//  Чистые функции без БД/сети — тестируются юнит-тестами (visionParts.test.js).
//  Картинки ходят в модель ТОЛЬКО как data:image/...;base64 URL (без внешних
//  хостов), размер/формат проверяются здесь, fail-closed.
// =============================================================================

const IMAGE_DATA_URL_RE = /^data:image\/(jpeg|png|gif|webp);base64,([A-Za-z0-9+/=]+)$/;
const MAX_IMAGE_BYTES = 1.2 * 1024 * 1024; // ~1.2 МБ на картинку (до base64)
const MAX_IMAGES = 3;

// Проверяет data-URL и возвращает { mime, bytes } или null.
function parseImage(dataUrl) {
  if (typeof dataUrl !== "string" || dataUrl.length > MAX_IMAGE_BYTES * 1.37 + 64) return null;
  const m = IMAGE_DATA_URL_RE.exec(dataUrl.trim());
  if (!m) return null;
  const bytes = Math.floor((m[2].length * 3) / 4);
  if (bytes > MAX_IMAGE_BYTES) return null;
  return { mime: `image/${m[1]}`, bytes };
}

// Content-часть OpenAI-совместимого формата для одного изображения.
function imagePart(dataUrl) {
  const ok = parseImage(dataUrl);
  if (!ok) {
    throw new Error("неподдерживаемое изображение: JPEG/PNG/GIF/WebP до 1.2 МБ");
  }
  return { type: "image_url", image_url: { url: dataUrl.trim() } };
}

// Разбирает вложения задачи: картинки → content-части, текст → как было.
// Возвращает { images: parts[], texts: attachments[] }.
function attachmentsToParts(attachments) {
  const images = [];
  const texts = [];
  for (const a of Array.isArray(attachments) ? attachments : []) {
    if (a && a.kind === "image" && typeof a.content === "string") {
      if (images.length >= MAX_IMAGES) throw new Error(`максимум ${MAX_IMAGES} изображения на задачу`);
      images.push(imagePart(a.content));
    } else if (a && typeof a.content === "string") {
      texts.push(a);
    }
  }
  return { images, texts };
}

// Есть ли в сообщениях image-части (для отключения кэша и выбора модели).
function hasImages(messages) {
  return (Array.isArray(messages) ? messages : []).some(
    (m) => Array.isArray(m && m.content) && m.content.some((p) => p && p.type === "image_url")
  );
}

module.exports = { parseImage, imagePart, attachmentsToParts, hasImages, MAX_IMAGES, MAX_IMAGE_BYTES };
