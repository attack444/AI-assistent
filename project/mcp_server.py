#!/usr/bin/env python3
"""
MCP-сервер AI Helper — подключение agent tools к Cursor / Claude Desktop.

Запуск:
  cd project && python mcp_server.py

Cursor (.cursor/mcp.json):
  {
    "mcpServers": {
      "ai-helper": {
        "command": "python",
        "args": ["/opt/ai-helper/project/mcp_server.py"],
        "env": { "SITES_ROOT": "/opt/sites" }
      }
    }
  }
"""
from __future__ import annotations

import asyncio
import json
import os
import sys
from pathlib import Path
from typing import Any, Dict, List

# project/ в PYTHONPATH
_ROOT = Path(__file__).resolve().parent
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

# Инструменты, полезные для разработки + GitHub + хостинг
MCP_TOOL_NAMES = frozenset({
    "read_file", "read_file_lines", "write_file", "str_replace", "create_file",
    "list_dir", "search_code", "smart_search", "run_command", "run_tests",
    "git_run", "diff_preview",
    "github_create_pr", "github_pr_list", "github_issue_list",
    "site_health_check", "dns_lookup", "system_overview",
    "flatten_site_layout", "wp_replace_urls",
})


def _load_tools():
    import tools as t

    fns = {k: v for k, v in t.TOOL_FUNCTIONS.items() if k in MCP_TOOL_NAMES}
    schemas: List[Dict[str, Any]] = []
    for item in t.TOOLS_SCHEMA:
        fn = item.get("function") or {}
        name = fn.get("name")
        if name in MCP_TOOL_NAMES:
            schemas.append(item)
    return fns, schemas


def _schema_to_mcp(fn_block: Dict[str, Any]) -> Dict[str, Any]:
    f = fn_block.get("function") or {}
    return {
        "name": f.get("name", ""),
        "description": f.get("description", ""),
        "inputSchema": f.get("parameters") or {"type": "object", "properties": {}},
    }


async def _run_stdio_mcp() -> None:
    try:
        from mcp.server import Server
        from mcp.server.stdio import stdio_server
        from mcp import types
    except ImportError as exc:
        print(
            "Установите MCP SDK: pip install mcp",
            file=sys.stderr,
        )
        raise SystemExit(1) from exc

    fns, schemas = _load_tools()
    server = Server("ai-helper")

    @server.list_tools()
    async def list_tools() -> list:
        return [
            types.Tool(
                name=s["name"],
                description=s["description"],
                inputSchema=s["inputSchema"],
            )
            for s in (_schema_to_mcp(x) for x in schemas)
            if s["name"]
        ]

    @server.call_tool()
    async def call_tool(name: str, arguments: dict | None) -> list:
        fn = fns.get(name)
        if not fn:
            return [types.TextContent(type="text", text=json.dumps({"ok": False, "error": f"Unknown tool: {name}"}))]
        try:
            result = fn(**(arguments or {}))
        except Exception as exc:
            result = {"ok": False, "error": str(exc)}
        return [types.TextContent(type="text", text=json.dumps(result, ensure_ascii=False, indent=2))]

    async with stdio_server() as (read_stream, write_stream):
        await server.run(read_stream, write_stream, server.create_initialization_options())


def main() -> None:
    os.chdir(_ROOT)
    asyncio.run(_run_stdio_mcp())


if __name__ == "__main__":
    main()
