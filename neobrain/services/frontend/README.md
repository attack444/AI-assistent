# NeoBrain UI — общий фронтенд-кит экосистемы

React + Vite + TypeScript + Tailwind CSS v4 + shadcn/ui (стиль `radix-nova`) +
lucide-react. Единая тёмная/светлая тема в стиле Vercel/Linear для
**neobrain.site**, **5mb2.ru** и главной хостинг-админки.

## Быстрый старт

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # прод-сборка в dist/
npm run lint     # oxlint
```

## Страницы

| Маршрут  | Что это                                                                 |
| -------- | ------------------------------------------------------------------------ |
| `/`      | UI-кит/style guide: цветовые токены, кнопки, тосты, скелетоны, переключатель темы и бренда |
| `/admin` | Главная хостинг-админка: сайдбар + мониторинг VPS, пользователи, 5mb2, логи ИИ, настройки |
| `/ide`   | ИИ-среда разработки: файловое дерево · редактор с вкладками · чат с ИИ-агентом |

## Дизайн-система

Все токены темы живут в [`src/index.css`](./src/index.css) как CSS-переменные
(`--background`, `--primary`, `--radius`, …) и подключены в Tailwind через
`@theme inline`. Переключение:

- **Тема** — класс `.dark` на `<html>`, управляется `next-themes`
  (`src/components/theme-provider.tsx`, `src/components/theme-toggle.tsx`).
- **Бренд** — атрибут `data-brand="neobrain" | "5mb2"` на `<html>`, управляется
  `src/components/brand-provider.tsx`. Neobrain — фиолетовый/неоново-синий,
  5mb2.ru — игровой оранжевый.

Компоненты shadcn/ui лежат в `src/components/ui/*` (сгенерированы `shadcn`
CLI, стиль `radix-nova`, base color `neutral`).

## Паттерны, используемые везде

- **Скелетоны** (`Skeleton` из shadcn) — показываются вместо контента, пока
  идёт имитация загрузки из БД (см. `pages/admin/sections/*`).
- **Тосты** (`sonner`, смонтирован в `App.tsx`) — уведомления в углу экрана
  на любое действие (успех/ошибка/инфо/промис).
- **Защита от двойного клика** — хук `src/hooks/use-async-action.ts`:
  пока предыдущий вызов не завершился, повторные клики игнорируются; кнопка
  использует `disabled={isPending}` и показывает `Loader2` спиннер.
- **Мобильная адаптивность** — сайдбар админки сворачивается в Sheet за
  иконкой-«бургером» (`SidebarTrigger`) на экранах `< 768px`; таблицы обёрнуты
  в `overflow-x-auto`; IDE переключается с 3 колонок на вкладки Файлы/Редактор/Чат
  на экранах `< 1024px` (проверено на вьюпорте iPhone 14, 390×844 — без
  горизонтального переполнения).

## Структура

```text
src/
├─ components/
│  ├─ ui/                 # shadcn/ui примитивы (button, card, table, sidebar, sonner, …)
│  ├─ theme-provider.tsx  # обёртка next-themes
│  ├─ theme-toggle.tsx    # переключатель светлая/тёмная/системная
│  └─ brand-provider.tsx  # переключатель бренда neobrain/5mb2
├─ hooks/
│  ├─ use-async-action.ts # защита от повторной отправки
│  └─ use-mobile.ts       # брейкпоинт для сайдбара (shadcn)
├─ data/                  # мок-данные для демо (пользователи, метрики, файлы, чат)
├─ pages/
│  ├─ style-guide-page.tsx
│  ├─ admin/              # сайдбар, шапка, разделы админки
│  └─ ide/                 # навбар, файловое дерево, редактор, чат с ИИ
└─ index.css               # глобальная тема (токены, шрифт Inter, радиусы)
```
