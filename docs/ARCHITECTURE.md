# NeoBrain Platform — Architecture

**Date:** 2026-10-19 (updated)
**Status:** Approved, in development

## 🎯 What we build

AI-native platform: client talks to AI agent, agent writes code, platform
publishes the result. One cycle: **idea → code → deploy → growth**.

**Reference products (ориентиры):**
- **Cursor** — agent workspace, terminal for agent, sub-agents, verification
- **Vercel** — deploy UX, two project types, subdomains + custom domain
- **Railway** — runtime orchestration, resource pool, fair-share

## 🏗️ Two project types

| Type | Name | Inside | For |
|------|------|--------|-----|
| `static` | 🌐 Website | Nginx serves files from `/opt/neobrain/deployed-sites/<id>/`. No containers. | Landings, business cards (90%) |
| `dynamic` | ⚙️ Web Application | Docker container `app-<id>` + optional `db-<id>` and `redis-<id>`. Isolated in `neobrain_sandbox`. | Shops, CRM, API (10%) |

## 📥 Code sources (3 options)

1. **GitHub** — clone repository (most popular).
2. **ZIP** — upload archive (universal).
3. **AI** — generate from scratch with our agent (our edge).

## 🖥️ Agent Workspace (Cursor-like)

**Current:** `ide-layout.js` — sidebar (task history) + preview (site preview).
**Tools (10):** `read_file`, `write_file`, `list_files`, `search_files`,
`edit_file`, `create_plan`, `test_site`, `web_search`, `remember_memory`,
`verify_code`.

**Target (Cursor-level):**
1. **File tree** — project file tree (left panel)
2. **Code editor** — Monaco or CodeMirror (center panel)
3. **Terminal panel** — xterm.js (bottom panel), backed by tool `run_command`
4. **Preview** — site preview (already exists)
5. **Agent chat** — right panel (already exists)

## ⌨️ Agent Terminal

**New tool `run_command`** — execute shell commands in project workspace.

- **Working dir:** `/data/sites/<projectId>/` — never `/` on host
- **Limits:** timeout 30s, max output 10KB, path validation
- **Security:** no access to `/var/run/docker.sock`, DB, host env
- **Transport:** native tool (child_process.spawn) or MCP server — TBD in Phase 4.4

## 🎛️ Two orchestration loops

### Loop A: Runtime (client apps)
- **Resource pool** — shared server pool
- **Fair-share scheduler** — one client can't exceed quota
- **Tariff → limits** — Free 256MB/0.25CPU, Starter 512MB/0.5CPU, Pro 2GB/2CPU
- **Circuit breaker** — 3 failures in 5min → stop + alert
- **Metrics** — CPU%, RAM%, RPS per container
- **Quotas** — max N projects per tier

### Loop B: Agent (AI agent)
**Done:** Function Calling, MCP, Memory, Chat summary, test_site,
search_files, retry loop, circuit breaker, Orchestrator (3.2),
Model Router (3.3), Verification pipeline (3.4), AgentBudget (3.1),
AgentTrace (3.1).

**Next:**
1. **Sub-agents** — parallel (code + review)
2. **Terminal tool** — `run_command`
3. **Context budget** — max tokens/step
4. **Tool budget** — max tool calls per task
5. **Observability** — step traces: tokens, tools, timing

## 🚀 Phases

| # | Phase | Status |
|---|-------|--------|
| 1.1 | DB: `Project.type` (static/dynamic) | ✅ Done |
| 1.2 | UI: type selection at project creation | ✅ Done |
| 2 | Nginx static serving (no site-* containers) | ✅ Done |
| 3.1 | AgentBudget + AgentTrace | ✅ Done |
| 3.2 | Orchestrator (unified loop) | ✅ Done |
| 3.3 | Model Router (fast/smart/code) | ✅ Done |
| 3.4 | Verification pipeline (eslint + tsc + test) | ✅ Done |
| **4.1** | **Worker: static/dynamic fork before static pipeline** | 🔄 **Current** |
| 4.2 | `deployDynamic` (Node.js MVP) | ⏳ |
| 4.3 | `deployDynamic` (Python) | ⏳ |
| 4.4 | Sub-agents + Terminal tool (`run_command`) | ⏳ |
| 5.1 | Auto-subdomains + SSL | ✅ Done |
| 5.2 | Domain UI in cabinet | ✅ Done |
| 5.3 | Custom client domain (DNS + SSL) | ⏳ |
| 6 | Tariffs, billing, resource pool, fair-share | ⏳ |

## 🔒 Security

- **Self-heal:** every 15min checks containers/files, restores
- **Auto-fix-statuses:** every 10min fixes statuses in DB
- **Check-sites-http:** every 5min pings live sites, logs issues
- **Cleanup-docker:** Sunday 4:00, clears build cache and dangling volumes
- **Backups:** local every 30min + 3:00 nightly; offsite TBD

## 📚 Related docs

- `PROJECT_RULES.md` — dev rules, critical constraints
- `STATUS.md` — current task status
- `MCP_SETUP.md` — MCP integration (Cursor → our tools)
