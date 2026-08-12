# NeoBrain UI

React-интерфейс экосистемы (хостинг-админка + AI IDE).

## Стек

- React 19 + Vite + TypeScript
- Tailwind CSS v4
- shadcn-подобные компоненты (`src/components/ui`)
- Lucide React, Sonner (toasts), Monaco Editor
- Dark / Light тема (next-themes), стиль Vercel / Linear

## Страницы

| Путь | Описание |
|------|----------|
| `/` | Хаб со ссылками |
| `/admin` | Хостинг-админка: сайдбар, метрики VPS, таблица пользователей |
| `/ide` | AI IDE: файловое дерево, Monaco, чат с агентом |

## Запуск

```bash
cd neobrain/services/ui
npm install
npm run dev
```

Сборка:

```bash
npm run build
npm run preview
```

## UX-паттерны

- **Skeleton** — пульсирующие заглушки при «загрузке из БД»
- **Toast** — уведомления об успехе/ошибке (Sonner)
- **LoadingButton** — `disabled` + спиннер против двойного клика
- **Mobile-first** — бургер-меню в админке, вкладки панелей в IDE, `overflow-x-auto` у таблиц
