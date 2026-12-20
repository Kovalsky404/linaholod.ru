# Лина Холод (`linaholod.ru`) — правила проекта (Antigravity)

Сайт персонального стилиста Лины Холод (`linaholod.ru` / `holodlina.ru`: главная, `/rent`, `/certificates`, Sanity Studio `/studio`) + Telegram-бот подарочных сертификатов `@linaholod_bot` (`grammy` + `satori` + SQLite).
Живая память и статус деплоя: `C:\Users\123\.gemini\config\plugins\behruz-core\references\memory\projects\holod-lending.md` и `vps-timeweb.md`. Процедура выкладки — [deploy/README.md](deploy/README.md). *(Старый `CONTEXT-HANDOVER.md` — исторический архив до бота и VPS, не использовать как источник правды.)*

## Стек и структура

- Веб: Next.js 16 (App Router, `output: "standalone"`), React 19, TypeScript, Tailwind CSS 4, Sanity CMS v5, Lenis, Lucide.
- Бот: `grammy`, `satori`, `esbuild` (`dist-bot/bot.mjs`), встроенный `node:sqlite`, `sharp`.
- Тесты: Vitest (`npm test`), Playwright (`npm run e2e`), ESLint + Prettier (`npm run lint`, `npm run format:check`).

## Команды

```bash
npm run dev           # сайт локально
npm run dev:studio    # Sanity Studio на :3333
npm run build         # сборка Next.js
npm run build:bot     # сборка Telegram-бота
npm test              # Vitest
npm run e2e           # Playwright
npm run lint && npm run format:check
```

Выкладка на Timeweb VPS (`root@194.87.43.128`, `/srv/projects/linaholod`): `bash /srv/projects/linaholod/repo/deploy/deploy.sh` (перезапускает `systemd`-службы `linaholod` на `:3001` и `linaholod-bot` и проверяет `200` + `image/webp`).
По договорённости с владельцем для этого проекта разрешены автокоммит и автодеплой после зелёных проверок.

## Жёсткие правила и ловушки

- **152-ФЗ:** сайт намеренно **НЕ собирает персональные данные** — никаких форм заявок и `/api/lead`, все кнопки ведут в Telegram.
- **Один экземпляр бота:** `linaholod-bot` работает на VPS — не запускай его локально с боевым `CERT_BOT_TOKEN`.
- **`sharp` в standalone:** `deploy.sh` специально копирует `node_modules/sharp` и `node_modules/@img` поверх standalone-сборки (и копирует `.next/standalone/.` с точкой в конце), иначе фото перестают отдаваться в `image/webp`. Не ломай этот шаг!
- **Модалки и Lenis:** при открытии модальных окон выставляй `body.style.overflow = "hidden"`, чтобы ставился на паузу `SmoothScroll`.
- **Локальный Windows dev:** из-за fake-ip прокси `cdn.sanity.io` может не открываться в `next dev` локально — на сервере работает штатно.

<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->
