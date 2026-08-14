// =============================================================================
//  Фабрика Runtime. Переключаемся между изолированным Docker и локальным
//  воркспейсом через переменную RUNTIME=docker|local (по умолчанию local).
//  В проде — docker; на VM без Docker — local.
// =============================================================================
const { LocalRuntime } = require("./localRuntime");
const { DockerRuntime } = require("./dockerRuntime");

async function createRuntime(generationId) {
  const kind = (process.env.RUNTIME || "local").toLowerCase();
  const rt = kind === "docker" ? new DockerRuntime(generationId) : new LocalRuntime(generationId);
  await rt.init();
  return { runtime: rt, kind };
}

module.exports = { createRuntime };
