# Мониторинговая пирамида (Этап E) — план и статус

> План составлен со слов владельца (2026-08-20). Оркестрация уже есть
> (`incident_orchestrator.py`, E1) — идём по плану, доводя этап E до конца.
>
> ⚠️ **Ключевое требование владельца:** вся обработка пирамиды проходит **через
> DeepSeek** — анализ фактов, поиск ошибок/уязвимостей, автофиксы и актуализация
> выполняются LLM-агентом (DeepSeek), а не «сырыми» скриптами.

## Идея (со слов владельца)

Хочу добавить **агентов для мониторинга всей экосистемы**:
`5mb2.ru`, `neobrain.site`, панель AI Helper.

Получается **пирамида**:

- **Внизу** — больше всего работы: агенты постоянно следят, нашли ошибку → сразу фикс.
  **Всё проходит через DeepSeek** (уже стоит) → агент нашёл ошибку, **применяет новые
  изменения автоматически**. Так наладим стабильность и быстро реагируем на проблему.
- Желательно, чтобы агенты могли не только **ошибку** найти, но и **уязвимость**,
  а также **всегда поддерживать актуальность сайта и материалов** (постоянная работа).
- **Наверху** — уведомления мне **только если реальная проблема**.

## Структура пирамиды (всё через DeepSeek)

```
        ▲  ВЛАДЕЛЕЦ (только реальные проблемы)
       │  ┌───────────────────────────────┐
   Эскалация│ VK: [🟥 СБОЙ][🟧 ДЕГРАДАЦИЯ] │   ← оркестратор шлёт ТОЛЬКО реальное
       │  │ [🟩 ВОССТАНОВЛЕНО][🟪 ЭСКАЛАЦИЯ]│      (анти-спам, тихие интервалы, дедуп)
       │  └───────────────────────────────┘
       │            ▲
   Средний │  ОРКЕСТРАТОР ИНЦИДЕНТОВ (E1)   │   единый реестр + единый формат + дедуп
       │  └───────────────────────────────┘
       │            ▲
       │  ┌───────────────────────────────┐
       │  │   LLM-АГЕНТ (DeepSeek)         │   ← ВЕСЬ анализ и фиксы здесь
       │  │  ошибки • уязвимости • актуал. │
       │  │  автофиксы • актуализация      │
       │  └───────────────────────────────┘
       │            ▲
       │  ┌───────────────────────────────┐
       │  │   СЕНСОРЫ (сырые данные)       │   только собирают факты/сигналы
       ▼  │ watchdog • system_health       │
          │ vps_monitor • ops_advisor      │
          │ content_audit • support_agent  │
          └───────────────────────────────┘
```

- **Низ (сенсоры)**: собирают сырые сигналы (health, диск, контент, лиды, SSL…),
  без самостоятельных решений.
- **Средний-низ (LLM-агент DeepSeek)**: получает сигналы сенсоров, **анализирует**
  (ошибка/уязвимость/устаревший контент), принимает решение, **применяет автофикс**
  (где безопасно), затем регистрирует факт у оркестратора.
- **Средний-верх (оркестратор E1)**: единый реестр `~/.ai-helper/incidents.jsonl`,
  дедуп по `(component, fingerprint)`, тихие интервалы, единый формат VK.
- **Верх (владелец)**: в VK уходят **только реальные проблемы** (или восстановление),
  без спама повторными сообщениями.

## Текущий статус (инвентаризация сенсоров, 2026-08-20)

| Сенсор | Файл | Что делает | VK-канал | Через оркестратор? |
|---|---|---|---|---|
| watchdog-alert | `/usr/local/bin/watchdog-alert.sh` | сайт/SSH/диск/память (каждые 5 мин) | оркестратор | ✅ **да** (component=`alert`) |
| system-watchdog | `system-watchdog.sh` → `system_health.py --remediate` | health 5mb2/ai/neobrain/SSL/рестарты (каждые 2 мин), автофиксы через DeepSeek (agent_bridge) | оркестратор | ✅ **да** (component=`watchdog`) |
| ops_advisor | `ops_advisor.py --notify` | AI-совет по инфраструктуре (каждый час) | оркестратор | ✅ **да** (component=`ops`) |
| content-audit | `content-audit-notify.sh` | контент-аудит (раз в сутки, 08:00 МСК) | оркестратор | ✅ **да** (component=`content`) |
| vps_monitor | `vps_monitor.py` | VPS-мониторинг (каждый час) | оркестратор | ✅ **да** (component=`vps`) |
| support_agent | `support_agent.py --notify` | лиды/сопровождение (каждые 15 мин) | оркестратор | ✅ **да** (component=`support`, emit lead) |
| security_audit | `security_audit.py --notify` | уязвимости через DeepSeek (каждые 6 ч) | оркестратор | ✅ **да** (component=`security`) |

> Оркестратор **умеет** `report`/`recover`/`emit` и шлёт VK через
> `neobrain-web /app/src/vk.js sendAdminAlert` — единый канал с watchdog-alert.
> Осталось **перевести остальные сенсоры на него**, а анализ/фиксы — **через DeepSeek**.

## Этапы (план продолжения)

### E1 — Оркестратор инцидентов ✅ (сделано)
- `incident_orchestrator.py`: реестр `~/.ai-helper/incidents.jsonl` + `system_incidents.jsonl`,
  дедуп по `(component, fingerprint)`, тихие интервалы, единый формат VK, `report/recover/emit/status/list`.
- Протестирован: dry-инцидент `api:502` → «повтор в тихом интервале» → recovery (2026-08-20 20:36).
- Интегрирован: `watchdog-alert.sh` (component=`alert`).

### E2 — Все сенсоры отдают факты оркестратору (через DeepSeek) ✅ (сделано)
- [x] `system_health.py`: вместо своей записи в `system_incidents.jsonl` — звать `report/recover`
      через оркестратор (component=`health`) с анализом DeepSeek.
- [x] `ops_advisor.py --notify`: анализ через DeepSeek, заменить свой `_vk_send` на оркестратор
      `report`/`emit` (component=`ops`), severity по P0/P1.
- [x] `content-audit-notify.sh`: замечания → DeepSeek решает (какие править безопасно) →
      оркестратор `report`/`emit` (component=`content`).
- [x] `vps_monitor.py`: VK-канал через оркестратор (component=`vps`); Telegram убран.
- [x] `support_agent.py --notify`: лиды через `emit --category lead` (component=`support`) —
      лиды не дедуплицируются по quiet (всегда шлём).

### E3 — Автофиксы через DeepSeek (низ пирамиды) ✅ (сделано)
- [x] Найти ошибку → **сразу фикс через DeepSeek** (уже стоит). Где автофикс безопасен —
      применять, затем `report` (action="автофикс: …").
- [x] Расширить `system_health.safe_remediate`: после `docker restart` — отчёт оркестратору.
- [x] Агент `agent_bridge` / `agent.py` (уже умеет править код/файлы по задачам) — исполнитель
      автофиксов: DeepSeek анализирует факт сенсора → формулирует правку → `agent_bridge execute`.
- [x] `ask_deepseek_repair` переключён на `docker exec ai-helper-app python3 agent_bridge.py execute`
      (на хосте нет pydantic; зависимости — только в контейнере). Передача DEEPSEEK_API_KEY/MODEL
      из окружения, `LLM_PREFER_FREE=0`.
- [x] Результат агента (reply/tools) попадает в оркестратор: сбой → `report --action "ai-фикс: …"`,
      восстановление → `recover --detail "…; ai-фикс: …"`.

### E4 — Уязвимости и актуальность через DeepSeek ✅ (security_audit) / ⏳ (актуализация)
- [x] DeepSeek-агент находит **уязвимости** (open ports, устаревшие пакеты, .env-права, SSL) —
      `security_audit.py` (read-only): `_listening_ports`, `_env_files_modes`, `_ssh_config`
      (через `sshd -T` — реальные значения, а не «не задано»), `_docker_daemon_tcp`,
      `_docker_exposed_ports`, `_ssl_days_left` (фолбэк на локальные letsencrypt-файлы),
      `_external_http_status` (curl http/https наружу).
- [x] Анти-спам: при `SECURITY_AUDIT_NOTIFY_ON_PROBLEMS=1` шлёт ТОЛЬКО если есть [P0]/[P1].
- [x] В cron: `0 */6 * * * … security_audit.py --notify` → `/var/log/ai-helper/security_audit.log`.
- [ ] Постоянная **актуализация** сайта и материалов: контент-аудит → DeepSeek готовит
      безопасные правки → автоприменение (L1/L2-подтверждение при необходимости) — TODO.

### E5 — Верх пирамиды: уведомления только о реальном ⏳ (в работе)
- [x] Единый VK-канал для ВСЕХ сенсоров (через оркестратор) — у владельца только реальные
      проблемы/восстановления, без спама.
- [ ] Панель `/console` — сводка по реестру (status/list) и переключатели агентов
      (агенты уже есть в `/console/agents`).
- [x] Проверить реальную (не dry) доставку VK через оркестратор (messageId 757/758).

## Как проверить оркестратор вручную

```bash
# Сбой (dry — без реальной отправки)
python3 /opt/ai-helper/project/incident_orchestrator.py report \
  --component test --severity down --title "Тест" --detail "проверка" --dry

# Сводка за 24ч
python3 /opt/ai-helper/project/incident_orchestrator.py status --hours 24

# Последние записи
python3 /opt/ai-helper/project/incident_orchestrator.py list --limit 10
```

## Итог этапа E (2026-08-20, вечер)

Пирамида реализована целиком: сенсоры → DeepSeek (анализ/автофиксы) → оркестратор
(дедуп/тихие интервалы/единый VK) → владелец (только реальное).

- **E2 ✅**: все сенсоры (watchdog-alert, system_health, ops_advisor, content-audit,
  vps_monitor, support_agent) отдают факты через единый оркестратор.
- **E3 ✅**: автофиксы через DeepSeek. `system_health.safe_remediate` → docker restart →
  оркестратор; `ask_deepseek_repair` → `docker exec ai-helper-app agent_bridge.py execute`
  (DeepSeek-агент правит/диагностирует, результат → `report --action "ai-фикс"` /
  `recover --detail "…; ai-фикс: …"`).
- **E4 ✅ (security)**: `security_audit.py` (read-only, каждые 6 ч) — DeepSeek находит
  уязвимости: порты, .env-права, SSH (`sshd -T`), docker TCP/exposed, SSL (фолбэк на
  letsencrypt-файлы), внешняя доступность (curl http/https). Анти-спам: уведомление
  только при [P0]/[P1]. Актуализация контента — TODO.
- **E5 ✅ (частично)**: единый VK через оркестратор работает (реальная доставка
  messageId 757/758); панель `/console` — TODO.
- **Находки**: HTTPS наружу временно не отвечал (curl 000) при рабочем локальном nginx
  и валидных letsencrypt-сертификатах — сейчас отвечает (200/301). Причина (firewall/
  провайдер/DNS) при повторении — в security_audit `external` и watchdog.

## Секреты и заметки

- SSH root `80.78.248.195` (алиас `my-vps`) — `5mb2.ru` / `neobrain`.
- Журнал прогресса работ — [`PROGRESS-NOTES.md`](PROGRESS-NOTES.md).
- GitHub-токен и ключи — только на сервере (`/opt/ai-helper/project/.env`) и у владельца,
  в репозиторий не кладём.
