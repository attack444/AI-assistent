# MCP — подключение AI Helper к Cursor

MCP (Model Context Protocol) даёт Cursor и Claude Desktop доступ к вашим agent tools на VPS: файлы, git, GitHub, SEO-проверки.

## Установка на VPS

```bash
cd /opt/ai-helper/project
pip install -r requirements-mcp.txt
```

## Запуск (stdio)

```bash
python mcp_server.py
```

## Cursor

Файл `.cursor/mcp.json` в проекте или глобально:

```json
{
  "mcpServers": {
    "ai-helper": {
      "command": "python3",
      "args": ["/opt/ai-helper/project/mcp_server.py"],
      "env": {
        "SITES_ROOT": "/opt/sites",
        "WORKSPACE_ROOTS": "/opt/ai-helper,/opt/sites"
      }
    }
  }
}
```

## Доступные tools

- Файлы: `read_file`, `write_file`, `str_replace`, `list_dir`, `search_code`
- Git: `git_run`, `diff_preview`
- GitHub: `github_pr_list`, `github_issue_list`, `github_create_pr` (нужен `gh auth login` на VPS)
- Хостинг: `site_health_check`, `dns_lookup`, `system_overview`

## GitHub на VPS

```bash
gh auth login
```

После этого агент и MCP смогут создавать PR и смотреть issues из чата.
