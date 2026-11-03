// =============================================================================
//  Схемы инструментов агента для НАТИВНЫХ tool calls (2026-10-31).
//
//  Зачем: раньше агент «угадывал» вызов инструмента по тексту ответа модели
//  (agentOrchestrator: isJson-эвристика). Модель отвечала прозой, эвристика
//  решала «это не JSON», и цикл заканчивался на первом шаге — файлы не
//  создавались (приёмка: 0/5 задач).
//
//  Здесь описания инструментов в формате OpenAI/DeepSeek:
//    { type: "function", function: { name, description, parameters } }
//  Массив передаётся в gateway.complete({ tools }) и дальше провайдеру.
//
//  Набор намеренно компактный: сначала инструменты, без которых агент не
//  может изменить проект. Остальные (deploy, visual_check и т.п.) больше не
//  нужны — хостинг снят с продукта.
// =============================================================================

const FILE_PATH = {
  type: "object",
  properties: {
    path: { type: "string", description: "Путь файла относительно корня проекта, например index.html или src/app.js" },
  },
  required: ["path"],
};

const TOOLS = [
  {
    type: "function",
    function: {
      name: "list_files",
      description: "Показать файлы проекта. Используй в начале задачи, чтобы понять структуру.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function",
    function: {
      name: "read_file",
      description: "Прочитать файл проекта целиком.",
      parameters: FILE_PATH,
    },
  },
  {
    type: "function",
    function: {
      name: "write_file",
      description:
        "Создать файл или полностью перезаписать его содержимое. Основной инструмент для создания кода, страниц, скриптов, данных и документов.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Путь файла относительно корня проекта" },
          content: { type: "string", description: "Полное содержимое файла" },
        },
        required: ["path", "content"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "edit_file",
      description:
        "Точечно заменить фрагмент в существующем файле. Используй, когда нужно поменять часть файла, а не перезаписывать целиком.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string" },
          old_string: { type: "string", description: "Точный фрагмент, который нужно найти (посимвольно)" },
          new_string: { type: "string", description: "На что заменить найденный фрагмент" },
        },
        required: ["path", "old_string", "new_string"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_files",
      description: "Найти текст в файлах проекта (поиск по содержимому).",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Строка или фрагмент для поиска" },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "run_command",
      description:
        "Выполнить команду в папке проекта (например, node --check utils.js или python script.py). Используй для проверки результата. Пиши имя программы в command, а параметры — в args.",
      parameters: {
        type: "object",
        properties: {
          command: { type: "string", description: "Имя программы: node, python, npm, git, ls и т.п. (без пробелов)" },
          args: {
            type: "array",
            items: { type: "string" },
            description: "Аргументы команды, например [\"--check\", \"utils.js\"]",
          },
          cwd: { type: "string", description: "Рабочая папка внутри проекта, по умолчанию \".\"" },
        },
        required: ["command"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "create_plan",
      description: "Зафиксировать план из 2–5 шагов перед крупной задачей.",
      parameters: {
        type: "object",
        properties: {
          steps: { type: "array", items: { type: "string" }, description: "Шаги плана" },
        },
        required: ["steps"],
      },
    },
  },
];

/** Массив схем для передачи в gateway.complete({ tools }). */
function getAgentTools({ allowedTools = null } = {}) {
  // run_command с Фазы 3.2 выполняется в worker-песочнице (docker, без сети).
  // Аварийный выключатель — DISABLE_RUN_COMMAND=1.
  let tools = TOOLS;
  if (process.env.DISABLE_RUN_COMMAND === "1") {
    tools = tools.filter((t) => t.function.name !== "run_command");
  }
  // Role Packs: роль может запретить опасные или ненужные инструменты.
  if (Array.isArray(allowedTools) && allowedTools.length > 0) {
    const allowed = new Set(allowedTools);
    tools = tools.filter((t) => allowed.has(t.function.name));
  }
  return tools;
}

/** Имена инструментов, доступных через нативные вызовы. */
function getAgentToolNames() {
  return getAgentTools().map((t) => t.function.name);
}

module.exports = { getAgentTools, getAgentToolNames };
