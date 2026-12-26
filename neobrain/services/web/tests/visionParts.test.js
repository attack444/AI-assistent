// Юнит-тесты visionParts (без БД/сети): формат, размер, разбор вложений.
const {
  parseImage, imagePart, attachmentsToParts, hasImages, MAX_IMAGES,
} = require("../src/utils/visionParts");

const tinyPng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

describe("visionParts", () => {
  test("parseImage: валидный PNG → mime+bytes, мусор/чужой формат → null", () => {
    expect(parseImage(tinyPng)).toEqual({ mime: "image/png", bytes: expect.any(Number) });
    expect(parseImage("data:image/svg+xml;base64,PHN2Zz4=")).toBeNull();
    expect(parseImage("hello")).toBeNull();
    expect(parseImage("data:image/png;base64,!!!")).toBeNull();
    expect(parseImage("data:image/jpeg;base64," + "A".repeat(2_000_000))).toBeNull(); // > 1.2 МБ
  });

  test("imagePart: возвращает content-часть OpenAI-формата или бросает", () => {
    const part = imagePart(tinyPng);
    expect(part.type).toBe("image_url");
    expect(part.image_url.url).toBe(tinyPng);
    expect(() => imagePart("bad")).toThrow(/JPEG\/PNG\/GIF\/WebP/);
  });

  test("attachmentsToParts: картинки отдельно, текст отдельно, лимит 3", () => {
    const { images, texts } = attachmentsToParts([
      { name: "shot.png", kind: "image", content: tinyPng },
      { name: "a.txt", content: "текст" },
    ]);
    expect(images).toHaveLength(1);
    expect(texts).toHaveLength(1);
    expect(texts[0].name).toBe("a.txt");

    expect(() => attachmentsToParts([
      { name: "1.png", kind: "image", content: tinyPng },
      { name: "2.png", kind: "image", content: tinyPng },
      { name: "3.png", kind: "image", content: tinyPng },
      { name: "4.png", kind: "image", content: tinyPng },
    ])).toThrow(`максимум ${MAX_IMAGES}`);
  });

  test("hasImages: находит image-части в массиве content", () => {
    expect(hasImages([{ role: "user", content: "текст" }])).toBe(false);
    expect(hasImages([{ role: "user", content: [{ type: "text", text: "t" }, imagePart(tinyPng)] }])).toBe(true);
    expect(hasImages([])).toBe(false);
  });
});
