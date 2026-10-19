// Тесты адаптивны: если eslint/html-validate не установлены (host),
// эти тесты пропускаются; в контейнере (где они есть) — проверяются реально.
const path = require("path");
const fs = require("fs/promises");
const os = require("os");
const { verifyProject } = require("../src/agentVerification");

describe("agentVerification", () => {
  let tmpDir;
  let toolsAvailable = {};

  beforeAll(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "verify-test-"));
    // Пробный запуск на пустой папке — чтобы узнать, какие инструменты доступны
    const probe = await verifyProject(tmpDir);
    toolsAvailable.eslint = !(probe.tools.find(t => t.name === "eslint")?.skipped);
    toolsAvailable.htmlValidate = !(probe.tools.find(t => t.name === "html-validate")?.skipped);
    console.log(
      `[agentVerification] eslint=${toolsAvailable.eslint}, ` +
      `html-validate=${toolsAvailable.htmlValidate}, ` +
      `code_validator=${!(probe.tools.find(t => t.name === "code_validator")?.skipped)}`
    );
  });

  afterAll(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  test("чистый HTML + JS → code_validator без ошибок", async () => {
    await fs.writeFile(
      path.join(tmpDir, "index.html"),
      '<!DOCTYPE html>\n<html lang="ru"><head><title>Test</title></head><body><button type="button">OK</button></body></html>'
    );
    await fs.mkdir(path.join(tmpDir, "js"), { recursive: true });
    await fs.writeFile(path.join(tmpDir, "js/app.js"), "console.log('hello');");

    const result = await verifyProject(tmpDir);
    const codeVal = result.tools.find(t => t.name === "code_validator");
    expect(codeVal.skipped).toBe(false);
    expect(codeVal.errors).toBe(0);
  });

  test("HTML с ошибкой (button без type) — если html-validate доступен", async () => {
    if (!toolsAvailable.htmlValidate) {
      console.log("    → пропущено (html-validate недоступен на этой машине)");
      return;
    }
    const dir2 = path.join(tmpDir, "bad");
    await fs.mkdir(dir2, { recursive: true });
    await fs.writeFile(
      path.join(dir2, "index.html"),
      '<!DOCTYPE html>\n<html lang="ru"><head><title>Test</title></head><body><button>OK</button></body></html>'
    );

    const result = await verifyProject(dir2);
    expect(result.ok).toBe(false);
    expect(result.totalErrors).toBeGreaterThan(0);
    expect(result.errors.some(e => e.rule === "no-implicit-button-type")).toBe(true);
  });

  test("плейсхолдер в HTML → code_validator ловит", async () => {
    const dir3 = path.join(tmpDir, "placeholder");
    await fs.mkdir(dir3, { recursive: true });
    await fs.writeFile(
      path.join(dir3, "index.html"),
      '<!DOCTYPE html><html><head><title>T</title></head><body><!-- ... --></body></html>'
    );

    const result = await verifyProject(dir3);
    expect(result.ok).toBe(false);
    const codeVal = result.tools.find(t => t.name === "code_validator");
    expect(codeVal.errors).toBeGreaterThan(0);
  });
});
