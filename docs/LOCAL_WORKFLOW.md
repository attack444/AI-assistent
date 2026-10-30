# Локальная разработка

## Где репозиторий

`D:\Рабочая\ai-helper-work`

- ветка разработки: `main`
- remote: `https://github.com/attack444/AI-assistent.git`
- старый локальный срез от 20.08.2026 сохранён в ветке `archive/local-2026-08-20-wip`
  и в bundle `D:\Рабочая\ai-helper-work-archive-2026-08-20.bundle`.

## Правило

Код меняется **только локально**. Сервер не редактируем вручную.

## Цикл

1. В VSCode: изменить код.
2. Проверить/закоммитить.
3. `git push origin main`.
4. На сервере:

```bash
cd /opt/ai-helper
bash project/deploy/from-git.sh
```

Скрипт делает `git pull --ff-only`, собирает web и worker, затем перезапускает стек.

## Проверка после деплоя

```bash
curl -s -o /dev/null -w "%{http_code}\n" https://neobrain.site/
docker service ps neobrain_web --no-trunc | head -2
docker service ps neobrain_worker --no-trunc | head -2
```

## Важно

- `project/.env` и секреты в Git не коммитим.
- Рабочие WIP-файлы сервера уже сохранены в коммите `384fb38d`.
- Старые временные скрипты (`verify_kb.py`, `diag_kb.sh`) лежат в archive-ветке; в main их нет.
