const { writeSchema } = require("../src/controllers/projectFilesController");

describe("IDE file write validation", () => {
  test("принимает файл ровно 2 МиБ в ASCII", () => {
    const content = "a".repeat(2 * 1024 * 1024);
    expect(writeSchema.safeParse({ path: "index.html", content }).success).toBe(true);
  });

  test("отклоняет >2 МиБ по UTF-8 байтам даже при меньшем числе символов", () => {
    const content = "é".repeat(1_100_000); // 2.2 МиБ в UTF-8
    const r = writeSchema.safeParse({ path: "index.html", content });
    expect(r.success).toBe(false);
  });

  test("отклоняет NUL и слишком длинный путь", () => {
    expect(writeSchema.safeParse({ path: "a\0b", content: "x" }).success).toBe(false);
    expect(writeSchema.safeParse({ path: "a".repeat(501), content: "x" }).success).toBe(false);
  });

  test("запрещает лишние поля (mass assignment)", () => {
    const r = writeSchema.safeParse({ path: "a.txt", content: "x", mode: 0o777 });
    expect(r.success).toBe(false);
  });
});
