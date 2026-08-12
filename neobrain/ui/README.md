# NeoBrain Ecosystem UI

React-интерфейсы для экосистемы **neobrain.site**, **5mb2.ru** и главной хостинг-админки.

## Стек

- Next.js 15 (App Router) + React 19
- Tailwind CSS v4
- shadcn/ui-компоненты (Radix + CVA)
- Lucide React
- next-themes (Dark / Light)
- Monaco Editor (`/ide`)
- Sonner (тосты)

## Маршруты

| Путь | Описание |
|------|----------|
| `/` | Хаб экосистемы |
| `/admin` | Хостинг-админка: сайдбар, здоровье VPS, пользователи |
| `/admin/users` | Пользователи Neobrain |
| `/admin/5mb2` | Управление 5mb2.ru |
| `/admin/ai-logs` | Логи ИИ |
| `/admin/settings` | Настройки |
| `/ide` | ИИ IDE: дерево файлов · редактор · чат агента |

## Тема

Глобальные CSS-переменные в `src/app/globals.css`:

- Фон: `#09090b` / белый
- Primary (Neobrain): фиолетово-синий indigo
- Акцент 5mb2: оранжевый
- Radius: `0.5rem` (8px)

## UX-паттерны

- Skeleton loaders при загрузке данных
- Toast-уведомления на действия
- Кнопки с `loading` → `disabled` + спиннер (защита от двойного клика)
- Mobile-first: бургер-меню в админке, переключатель панелей в IDE, `overflow-x-auto` у таблиц

## Запуск

```bash
cd neobrain/ui
npm install
npm run dev
# http://localhost:3000/admin
# http://localhost:3000/ide
```

Сборка:

```bash
npm run build && npm start
```
