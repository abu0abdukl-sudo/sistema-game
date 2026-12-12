# Бот «Система» — напоминания в Telegram

Работает на Cloudflare Workers, бесплатно и без сервера.

## Что делает
- 09:00 — новый ежедневный квест; в понедельник — новый босс недели
- 14:00 — срочный квест (если ежедневка ещё не закрыта)
- 20:00 — проверка: ежедневка не закрыта, серия под угрозой
- 23:00 — последнее предупреждение
- Утром сбрасывает серию, если вчера ежедневка не закрыта
- Команды: /done, /status, /boss, /quest, /stop, /start, /help

## Установка через сайт Cloudflare
1. Telegram → @BotFather → /newbot → получи токен.
2. Cloudflare → Workers & Pages → Create → Worker → назови `sistema-bot` → Deploy.
3. Edit code → удали всё, вставь `worker.js` → Deploy.
4. Storage & Databases → KV → Create namespace `sistema_users`.
5. Worker → Settings → Bindings → Add → KV namespace: имя переменной `USERS`, выбрать `sistema_users`.
6. Settings → Variables and Secrets:
   - `BOT_TOKEN` (Secret) — токен от BotFather
   - `WEBHOOK_SECRET` (Secret) — любая длинная строка из букв и цифр
   - `GAME_URL` (Text) — ссылка на игру (необязательно)
7. Settings → Trigger events → Cron: добавить 4 штуки
   `0 3 * * *`, `0 8 * * *`, `0 14 * * *`, `0 17 * * *`
8. Подключить webhook — открыть в браузере (подставить свои значения):
   `https://api.telegram.org/botТОКЕН/setWebhook?url=https://sistema-bot.ТВОЙ-ПОДДОМЕН.workers.dev/webhook&secret_token=ТВОЙ_WEBHOOK_SECRET`
   Должно ответить `"ok":true`.
9. Напиши боту /start.

## Установка через wrangler (по желанию)
```
npx wrangler kv namespace create USERS   # id вставить в wrangler.toml
npx wrangler secret put BOT_TOKEN
npx wrangler secret put WEBHOOK_SECRET
npx wrangler deploy
```
