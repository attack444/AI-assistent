# NeoBrain UI Kit (`services/web-ui`)

React + Tailwind CSS + shadcn/ui + `lucide-react` — новый интерфейсный слой экосистемы
(`neobrain.site`, `5mb2.ru` и главная хостинг-админка). Собран на Vite, не завязан на
Express/EJS из `services/web` и может разрабатываться отдельно; сборка (`npm run build`)
кладёт статику в `dist/`, которую позже можно раздавать через nginx/Express как обычные
статические файлы.

## Стек

- **React 19 + TypeScript + Vite** — быстрый dev-сервер и сборка.
- **Tailwind CSS v4** (CSS-first конфигурация прямо в `src/index.css`, без `tailwind.config.js`).
- **shadcn/ui**-стиль компонентов (Radix UI + `class-variance-authority`) — `src/components/ui/*`.
- **lucide-react** — иконки.
- **react-router-dom** — маршруты `/`, `/admin/*`, `/ide`.
- **sonner** — тосты (уведомления в правом нижнем углу).

## Глобальная тема (`src/index.css`)

Файл `src/index.css` — это `globals.css` проекта. В нём:

- CSS-переменные для светлой (`:root`) и тёмной (`.dark`) темы в стиле Vercel/Linear:
  фон `#ffffff` / `#09090b`, текст тёмно-серый / белый, шрифт Inter (подключён в
  `index.html` через Google Fonts, с системным фолбэком).
- Умеренный радиус скругления `--radius: 0.5rem` (8px, `rounded-lg`).
- Основной акцент `--primary` — фиолетовый/неоново-синий (NeoBrain SaaS).
- Отдельные брендовые токены `--brand-neobrain` и `--brand-5mb2` (игровой, драйвовый
  оранжево-неоновый) — используются точечно (бейджи, ссылки), не заменяя основной `primary`.
- Переключение темы — `ThemeProvider` (`src/components/theme-provider.tsx`) хранит выбор
  в `localStorage` и переключает класс `.dark` на `<html>`.

## Страницы

- **`/`** — лендинг дизайн-системы со ссылками на `/admin` и `/ide`, переключателем темы.
- **`/admin`** — главная хостинг-админка:
  - `src/layouts/admin-layout.tsx` — адаптивный сайдбар (фиксирован на десктопе,
    сворачивается в «бургер» + `Sheet`-дровер на мобильных) и топбар.
  - `src/pages/admin/dashboard.tsx` — карточки здоровья сервера (CPU/RAM/Disk с
    `Progress`) в сетке `grid-cols-1 md:grid-cols-3`, таблица последних пользователей
    с бейджами статуса подписки. Скелетоны на время "загрузки из БД" (мок с задержкой).
  - Остальные пункты сайдбара (`Пользователи`, `5mb2.ru`, `Логи ИИ`, `Настройки`) — заглушки
    с общим стилем, готовые к наполнению.
- **`/ide`** — AI IDE для `neobrain.site`:
  - `src/components/ide/ide-navbar.tsx` — навбар с кнопкой «Развернуть сайт для
    проверки» (защита от даблклика + спиннер) и индикатором Docker-контейнера
    (зелёный/красный).
  - Десктоп: 3 гибкие колонки `grid-cols-[2fr_5fr_3fr]` (≈20/50/30%) — файловое дерево,
    редактор с вкладками и подсветкой синтаксиса (без Monaco — лёгкая
    textarea+`<pre>`-подсветка, см. `src/components/ide/code-editor.tsx`), чат с ИИ.
  - Мобильные экраны — те же 3 области переключаются вкладками (`Tabs`), чтобы ничего
    не вылезало за пределы экрана (проверено на 390×844, iPhone 14).
  - Чат (`src/components/ide/chat-panel.tsx`): автоскролл к последнему сообщению,
    визуально разные пузыри пользователя/ИИ, `Textarea`, растущая по высоте, кнопка
    отправки с защитой от повторного клика.

## Паттерны, использованные во всех разделах

- **Скелетоны** (`src/components/ui/skeleton.tsx`) — пульсирующие серые заглушки на
  время загрузки данных (см. `HealthCard`, `UsersTable`).
- **Тосты** (`sonner`, обёртка `src/components/ui/sonner.tsx`) — вызываются через
  `toast.success(...)` / `toast.error(...)` на любое значимое действие.
- **Защита от двойного клика** — хук `src/hooks/use-async-action.ts`: пока промис не
  завершился, кнопка получает `disabled` и иконку-спиннер (`lucide-react` `Loader2`),
  повторные клики игнорируются.
- **Мобильная адаптивность** — `overflow-x-auto` в таблицах (`src/components/ui/table.tsx`),
  проверено на ширине iPhone 14 (390px) для `/admin` и `/ide`.

## Запуск

```bash
cd services/web-ui
npm install
npm run dev      # http://localhost:5173
npm run build    # сборка в dist/
```
