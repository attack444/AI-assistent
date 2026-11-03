const bcrypt = require("bcryptjs");

describe("bcryptjs 3.0.3 compatibility", () => {
  test("hash/compare работают со стандартным синтаксисом authController", async () => {
    const hash = await bcrypt.hash("TestPass123!", 10);
    expect(hash).toMatch(/^\$2[aby]\$10\$/);
    expect(await bcrypt.compare("TestPass123!", hash)).toBe(true);
    expect(await bcrypt.compare("wrong", hash)).toBe(false);
  });

  test("старые bcrypt-хэши ($2a$) читаются", async () => {
    // bcryptjs 3 выдаёт $2b$, но старые аккаунты хранят $2a$ — проверяем
    // совместимость формата на том же алгоритме.
    const hash = await bcrypt.hash("password", 10);
    const legacy = "$2a$" + hash.slice(4);
    expect(await bcrypt.compare("password", legacy)).toBe(true);
  });
});
