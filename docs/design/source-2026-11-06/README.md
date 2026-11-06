# NeoBrain — исходный дизайн (канон)

Дата получения: 2026-11-06  
Источник: `C:\Users\Вячеслав\Downloads\Untitled.zip`  
SHA-256 исходного ZIP: `9BEB0EA04A0959E17FBD44D2946384542A276E446E67DBE8989C0A88FA863B9A`

Это **эталонные макеты интерфейса NeoBrain**, а не скриншоты старой вёрстки:

- `overview.png` — dashboard;
- `agents.png` — каталог агентов;
- `agent-dialog.png` — новая задача/конфигурация;
- `projects.png` — проекты и шаблоны;
- `ide.png` — IDE + ИИ-помощник;
- `balance.png` — баланс и история;
- `seo-tools.png` — аудит;
- `learn.png` — курсы;
- `help.png` — помощь;
- `profile.png` — настройки.

Размеры — 1440 px по ширине, фон и палитра — из `app-v2.css`
(`--nb-bg`, `--nb-panel`, `--nb-line`, `--nb-accent`, `--nb-text`, `--nb-muted`).
Макеты — **рабочий референс**: их можно дополнять (мобильные и light-состояния,
пустые/error/hover), но дизайн-язык не меняется. Изменения интерфейса —
по правилам `AGENTS.md`, раздел «Дизайн: макет — закон».  
Проверка исходников и ограничений: [../DESIGN_SOURCE_CHECK_2026-11-06.md](../DESIGN_SOURCE_CHECK_2026-11-06.md).
