# NeoBrain Web UI

React-интерфейс экосистемы (neobrain.site · 5mb2.ru · хостинг-админка).

## Стек

- **Next.js 15** (App Router) + **React 19**
- **Tailwind CSS v4** + shadcn/ui-подобные компоненты (Radix)
- **Lucide React**, **next-themes**, **Sonner**, **Monaco Editor**

## Тема

Глобальные CSS-переменные в `src/app/globals.css`:

| Токен | Light | Dark |
|-------|-------|------|
| Background | `#ffffff` | `#09090b` |
| Foreground | zinc-900 | white |
| Primary (NeoBrain) | indigo `#6366f1` | `#818cf8` |
| Accent 5mb2 | rose `#f43f5e` | `#fb7185` |
| Radius | `0.5rem` (8px) | |

Шрифт: **Geist** / Geist Mono.

## Страницы

| URL | Описание |
|-----|----------|
| `/` | Хаб со ссылками |
| `/admin` | Хостинг-админка: сайдбар, CPU/RAM/Disk, таблица пользователей |
| `/admin/*` | Разделы: пользователи, 5mb2, логи ИИ, настройки |
| `/ide` | ИИ-IDE: дерево файлов · Monaco · чат агента |
| `/ide/preview` | Превью развёрнутого сайта |

## UX-паттерны

- **Skeleton loaders** при загрузке данных
- **Toasts** (Sonner) на каждое действие
- **Loading + disabled** на кнопках отправки (защита от двойного клика)
- **Mobile-first**: бургер-сайдбар, `overflow-x-auto` у таблиц, панели IDE на узких экранах

## Запуск

```bash
cd neobrain/web-ui
npm install
npm run dev
# http://localhost:3000/admin  ·  http://localhost:3000/ide
```

Сборка:

```bash
npm run build && npm start
```
