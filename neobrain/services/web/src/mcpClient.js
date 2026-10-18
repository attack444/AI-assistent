// =============================================================================
//  MCP-КЛИЕНТ (Model Context Protocol).
//  Позволяет подключать внешние инструменты (Tavily, GitHub и т.д.)
//  без изменения ядра агента.
// =============================================================================
const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const { StdioClientTransport } = require("@modelcontextprotocol/sdk/client/stdio.js");

// Хранилище активных подключений: имя сервера -> { client, transport, tools }
const connections = new Map();

// Запуск MCP-сервера. command — массив, например ["npx", "-y", "@tavily/mcp-server"].
async function connectServer(name, command, env = {}) {
  if (connections.has(name)) return connections.get(name);

  try {
    const transport = new StdioClientTransport({
      command: command[0],
      args: command.slice(1),
      env: { ...process.env, ...env }
    });

    const client = new Client({ name: "neobrain-agent", version: "1.0.0" }, { capabilities: {} });
    await client.connect(transport);

    const toolsResponse = await client.listTools();
    
    const info = { client, transport, tools: toolsResponse.tools || [] };
    connections.set(name, info);
    
    console.log(`[MCP] Подключен сервер "${name}". Инструменты: ${info.tools.map(t => t.name).join(", ")}`);
    return info;
  } catch (err) {
    console.error(`[MCP] Ошибка подключения к "${name}":`, err.message);
    return null;
  }
}

// Получить список всех доступных MCP-инструментов.
async function listAllTools() {
  if (readyPromise) await readyPromise;
  const all = [];
  for (const [serverName, info] of connections.entries()) {
    for (const tool of info.tools) {
      all.push({
        server: serverName,
        name: tool.name,
        description: tool.description,
        inputSchema: tool.inputSchema
      });
    }
  }
  return all;
}

// Вызвать MCP-инструмент.
async function callTool(serverName, toolName, args) {
  const info = connections.get(serverName);
  if (!info) return { ok: false, error: `Сервер ${serverName} не подключен` };

  try {
    const result = await info.client.callTool({ name: toolName, arguments: args });
    
    // MCP возвращает массив контентов (текст, картинки). Достаем текст.
    let text = "";
    for (const c of result.content || []) {
      if (c.type === "text") text += c.text + "\n";
    }
    return { ok: true, result: text.trim() || result.content };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// Инициализация известных серверов (запускается при старте web).
let readyPromise = null;

async function initDefaultServers() {
  if (readyPromise) return readyPromise;
  readyPromise = (async () => {
    // Подключаем официальный сервер файловой системы (доступ к /tmp)
    await connectServer("filesystem", ["npx", "-y", "@modelcontextprotocol/server-filesystem", "/tmp"]);
    console.log("[MCP] Автоподключение завершено.");
  })();
  return readyPromise;
}

async function disconnectAll() {
  for (const [name, info] of connections.entries()) {
    try {
      await info.client.close();
      console.log(`[MCP] Отключен сервер "${name}"`);
    } catch (err) {
      console.error(`[MCP] Ошибка отключения "${name}":`, err.message);
    }
  }
  connections.clear();
}

module.exports = { connectServer, listAllTools, callTool, initDefaultServers, disconnectAll };
