// Сборка бота сертификатов в один файл: dist-bot/bot.mjs.
//
// Всё, кроме sharp, вшивается в бандл (grammY, satori с его wasm, код из
// src/lib/cert). sharp остаётся внешним: у него нативные библиотеки, а
// deploy.sh и так кладёт полный пакет sharp в рабочий каталог сайта —
// бот запускается оттуда же и берёт его из current/node_modules.
//
// Запуск: npm run build:bot
import { build } from "esbuild";

const sha = process.env.CERT_BUILD ?? "";

await build({
  entryPoints: ["src/bot/main.ts"],
  outfile: "dist-bot/bot.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  external: ["sharp"],
  // CommonJS-зависимости внутри ESM-бандла зовут require — даём его.
  banner: {
    js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);",
  },
  define: sha ? { "process.env.CERT_BUILD": JSON.stringify(sha) } : {},
  logLevel: "warning",
});

console.log("✓ dist-bot/bot.mjs");
