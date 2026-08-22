# PROGRESS-NOTES — журнал прогресса серверных фиксов (VPS 80.78.248.195)

> Ведущий файл прогресса по работам на VPS (`5mb2.ru` / `neobrain.site` / панель AI Helper).
> Планы и статусы этапов — в [`MONITORING_PYRAMID.md`](MONITORING_PYRAMID.md).
> Рабочий каталог на сервере: `/opt/ai-helper/project` (bind-mount `/app` в контейнере `ai-helper-app`).

## 2026-08-20 — Этап E (мониторинговая пирамида) — ЗАВЕРШЁН

Пирамида реализована целиком: сенсоры → DeepSeek (анализ/автофиксы) → оркестратор
(дедуп/тихие интервалы/единый VK) → владелец (только реальное).

### E1 — Оркестратор инцидентов ✅
- `incident_orchestrator.py`: реестр `~/.ai-helper/incidents.jsonl` + `system_incidents.jsonl`,
  дедуп по `(component, fingerprint)`, тихие интервалы, единый формат VK.
- Исправлен баг `fingerprint` → `make_fingerprint` (TypeError при пустом fingerprint), бэкап `.bak-fpfix`.
- Протестирована реальная доставка VK (не dry): messageId 757 / 758.

### E2 — Все сенсоры через оркестратор ✅
| Сенсор | component | Расписание |
|---|---|---|
| watchdog-alert.sh | `alert` | каждые 5 мин |
| system-watchdog.sh → system_health.py --remediate | `watchdog` | каждые 2 мин |
| ops_advisor.py --notify | `ops` | каждый час |
| vps_monitor.py | `vps` | каждый час (Telegram убран) |
| support_agent.py --notify | `support` (emit lead) | каждые 15 мин |
| content-audit-notify.sh | `content` | 08:00 МСК |
| security_audit.py --notify | `security` | каждые 6 ч |

### E3 — Автофиксы через DeepSeek ✅
- Исполнитель автофиксов: `agent_bridge.py` в контейнере.
- `ask_deepseek_repair` в `system_health.py` переключён на
  `docker exec -w /app -e LLM_PREFER_FREE=0 -e DEEPSEEK_API_KEY=… -e DEEPSEEK_MODEL=deepseek-chat
  ai-helper-app python3 /app/agent_bridge.py execute <message>`.
  (На хосте нет pydantic/openai — зависимости только в контейнере.)
- Результат агента → оркестратор: сбой → `report --action "ai-фикс: …"`,
  восстановление → `recover --detail "…; ai-фикс: …"`.

### E4 — Уязвимости и актуальность ✅ (security) / ⏳ (актуализация контента — TODO)
- `security_audit.py` (read-only): порты, .env-права, SSH (`sshd -T` — реальные значения),
  docker TCP/exposed, SSL (фолбэк на локальные letsencrypt-файлы), внешняя доступность (curl).
- Анти-спам: `SECURITY_AUDIT_NOTIFY_ON_PROBLEMS=1` → уведомление только при [P0]/[P1].
- В cron: `0 */6 * * * … security_audit.py --notify`.
- TODO: актуализация контента (контент-аудит → DeepSeek готовит правки → автоприменение).

### E5 — Верх пирамиды ✅ (частично) / ⏳ (панель /console — TODO)
- Единый VK-канал через оркестратор для всех сенсоров — реальная доставка подтверждена.
- TODO: панель `/console` — сводка по реестру и переключатели агентов.

### Находки/исправления
- Ложноположительный [P1] «SSL без notAfter» — сертификаты валидны (letsencrypt, ~70-86 дней),
  проблема была во временной недоступности 443 снаружи. Добавлен фолбэк на локальные файлы cert.
- Ложноположительный [P1] «SSH-конфигурация не задана» — grep по sshd_config не видел Include;
  реальная безопасная конфигурация (PasswordAuthentication no, PermitRootLogin prohibit-password)
  видна через `sshd -T`.
- HTTPS наружу временно отвечал curl 000 при рабочем локальном nginx; сейчас 200/301.
  Отслеживается через `security_audit external` и watchdog.
- Ошибка экранирования кавычек через Windows cmd → SSH (`python3 -c "…"` ломается):
  рабочий паттерн — временный `.test_*.py` + scp + запуск + `rm -f`.

## Секреты
- SSH root `80.78.248.195` (алиас `my-vps`).
- GitHub-токен и прочие ключи — НЕ хранятся в этом каталоге, только на сервере в `/opt/ai-helper/project/.env`
  и у владельца.
