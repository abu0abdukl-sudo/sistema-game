// Бот «Система» — напоминания для игры «Система — прокачка себя»
// Cloudflare Worker: webhook от Telegram + cron-напоминания + KV для игроков.
// Переменные: BOT_TOKEN (секрет), WEBHOOK_SECRET (секрет), GAME_URL (ссылка на игру, необязательно)
// KV binding: USERS

const TZ = 6; // Бишкек, UTC+6

const BOSSES = [
  { n: 'Лень', d: 'Шепчет «завтра начнёшь». Сильнее всего утром.', h: ['Встать по первому будильнику 3 дня подряд', 'Сделать дело, которое откладывал больше недели', 'Тренировка 30 мин 3 дня подряд'] },
  { n: 'Король Дофамина', d: 'Кормит быстрым удовольствием и крадёт энергию.', h: ['Целый день без коротких видео: Reels, Shorts, TikTok', 'Удалить соцсети с телефона на 48 часов', 'Ни одной игры до вечера 3 дня подряд'] },
  { n: 'Прокрастинация', d: 'Прячет главное за кучей мелких дел.', h: ['Закончить одну начатую задачу полностью', '2 часа работы по таймеру, телефон в другой комнате', 'Составить план недели и сделать первый пункт сегодня'] },
  { n: 'Страх начала', d: 'Не даёт сделать первый шаг.', h: ['Сделать первый шаг в проекте, о котором давно думаешь', 'Выложить свою работу публично', 'Написать человеку, у которого можно поучиться'] },
  { n: 'Бесконечная лента', d: 'Съедает часы, пока ты листаешь.', h: ['Экранное время меньше 2 часов за день', 'Телефон вне спальни 3 ночи подряд', 'Час книги вместо скролла'] },
  { n: 'Тень сомнений', d: 'Говорит, что у тебя не получится.', h: ['Записать 10 своих побед за жизнь', 'Довести до конца то, в чём не был уверен', 'Пройти хардкор-квест 3 дня подряд'] },
  { n: 'Хаос', d: 'Беспорядок вокруг — беспорядок в голове.', h: ['Разобрать рабочее место полностью', 'Навести порядок в телефоне и файлах', 'Расписать бюджет на месяц'] },
  { n: 'Слабость тела', d: 'Делает тебя медленным и усталым.', h: ['10 000 шагов за один день', 'Тренировка 45 минут', '5 дней без фастфуда и сладкой газировки'] },
];

const EMQ = [
  '30 приседаний', '15 минут чтения', '30 минут без телефона', 'Сделай одну задачу, которую откладывал',
  'Запиши 3 идеи для контента', '40 отжиманий за любое число подходов', 'Выучи 5 новых слов',
  '100 махов бокеном', 'Планка 2 минуты', 'Разбери рабочее место за 10 минут',
];

const MORNING = [
  'Новый день — новый ежедневный квест. Система ждёт.',
  'Охотник, ты проснулся. Квесты открыты.',
  'Сегодняшний ты сильнее вчерашнего, если закроешь ежедневку.',
  'Ранг не растёт сам. Пора в данж.',
];

const KB = {
  inline_keyboard: [
    [{ text: '✅ Ежедневка закрыта', callback_data: 'done' }],
    [{ text: '⚔️ Срочный квест', callback_data: 'quest' }, { text: '👹 Босс недели', callback_data: 'boss' }],
    [{ text: '📊 Статус', callback_data: 'status' }],
  ],
};

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const localDate = (ms = Date.now()) => new Date(ms + TZ * 3600e3).toISOString().slice(0, 10);
const gap = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const isMonday = () => new Date(Date.now() + TZ * 3600e3).getUTCDay() === 1;

function weekBoss() {
  const t = new Date(Date.now() + TZ * 3600e3);
  const dow = (t.getUTCDay() + 6) % 7;
  const mon = new Date(t.getTime() - dow * 864e5).toISOString().slice(0, 10);
  const i = Math.floor(gap('2026-01-05', mon) / 7);
  return BOSSES[((i % BOSSES.length) + BOSSES.length) % BOSSES.length];
}

async function tg(env, method, body) {
  const r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return r.json().catch(() => ({}));
}

async function send(env, chat, text, kb = KB) {
  const res = await tg(env, 'sendMessage', { chat_id: chat, text, parse_mode: 'HTML', reply_markup: kb, disable_web_page_preview: true });
  // игрок заблокировал бота — отключаем рассылку ему
  if (res && res.error_code === 403) {
    const u = await getU(env, chat);
    if (u) { u.on = false; await putU(env, chat, u); }
  }
  return res;
}

const getU = async (env, id) => JSON.parse((await env.USERS.get('u:' + id)) || 'null');
const putU = (env, id, u) => env.USERS.put('u:' + id, JSON.stringify(u));
const gameLink = (env) => (env.GAME_URL ? `\n\n🎮 <a href="${env.GAME_URL}">Открыть Систему</a>` : '');

function bossText() {
  const b = weekBoss();
  return `👹 <b>Босс недели: ${b.n}</b>\n${b.d}\n\nРеальные испытания (удар −15):\n${b.h.map((x) => '⚔️ ' + x).join('\n')}\n\nОтмечай удары в игре.`;
}

function statusText(u) {
  const today = localDate();
  return `📊 <b>Статус Охотника</b>\nСерия: <b>${u.streak} дн.</b>\nРекорд: ${u.best} дн.\nЕжедневка сегодня: ${u.done === today ? '✅ закрыта' : '❌ не закрыта'}\nБосс недели: ${weekBoss().n}`;
}

async function markDone(env, chat, u) {
  const today = localDate();
  if (u.done === today) return send(env, chat, `Сегодня уже отмечено. Серия: <b>${u.streak} дн.</b> Отдыхай, Охотник.`);
  u.streak = u.done && gap(u.done, today) === 1 ? u.streak + 1 : 1;
  u.best = Math.max(u.best || 0, u.streak);
  u.done = today;
  await putU(env, chat, u);
  let t = `[СИСТЕМА] ✅ Ежедневный квест выполнен.\nСерия: <b>${u.streak} дн.</b> 🔥`;
  if (u.streak === 3) t += '\n\n🏅 Титул: «Пробуждённый»';
  if (u.streak === 7) t += '\n\n🏅 Титул: «Неудержимый». Неделя без пропусков!';
  if (u.streak === 30) t += '\n\n👑 Титул: «Легенда дисциплины». Месяц!';
  t += '\n\nНе забудь открыть сундук дня в игре.';
  return send(env, chat, t);
}

async function handle(update, env) {
  const cb = update.callback_query;
  const msg = update.message;
  const chat = cb ? cb.message.chat.id : msg && msg.chat.id;
  if (!chat) return;
  if (cb) await tg(env, 'answerCallbackQuery', { callback_query_id: cb.id });

  const cmd = cb ? cb.data : ((msg.text || '').trim().split(/[\s@]/)[0].replace('/', '').toLowerCase());
  let u = await getU(env, chat);

  if (cmd === 'start' || !u) {
    u = u || { streak: 0, best: 0, done: '' };
    u.on = true;
    await putU(env, chat, u);
    if (cmd === 'start' || !msg || msg.text) {
      return send(env, chat,
        `[СИСТЕМА] Игрок обнаружен.\n\nТы получил право стать Охотником. Каждый день я буду напоминать:\n🌅 09:00 — новый ежедневный квест\n⚡ 14:00 — срочный квест\n🌆 20:00 — проверка, если ежедневка не закрыта\n🌙 23:00 — последнее предупреждение\n👹 понедельник — новый босс недели\n\nЗакрыл все квесты в игре — жми «✅ Ежедневка закрыта».${gameLink(env)}`);
    }
  }

  switch (cmd) {
    case 'done': return markDone(env, chat, u);
    case 'status': return send(env, chat, statusText(u));
    case 'boss': return send(env, chat, bossText());
    case 'quest': return send(env, chat, `⚠️ <b>Срочный квест</b>\n${pick(EMQ)}\n\nУ тебя 1 час. Отметь его в игре.`);
    case 'stop':
      u.on = false; await putU(env, chat, u);
      return send(env, chat, 'Напоминания выключены. Вернуться: /start', { remove_keyboard: true });
    case 'help':
    default:
      return send(env, chat, `Команды:\n/done — ежедневка закрыта\n/status — серия и статус\n/boss — босс недели\n/quest — срочный квест\n/stop — выключить напоминания\n/start — включить снова${gameLink(env)}`);
  }
}

async function forEachUser(env, fn) {
  let cursor;
  do {
    const r = await env.USERS.list({ prefix: 'u:', cursor });
    for (const k of r.keys) {
      const id = k.name.slice(2);
      const u = await getU(env, id);
      if (u && u.on) { try { await fn(id, u); } catch (e) {} }
    }
    cursor = r.list_complete ? null : r.cursor;
  } while (cursor);
}

async function runCron(cron, env) {
  const today = localDate();
  const yesterday = localDate(Date.now() - 864e5);
  const hour = new Date(Date.now() + TZ * 3600e3).getUTCHours();

  await forEachUser(env, async (id, u) => {
    if (hour === 9) {
      let t = `🌅 ${pick(MORNING)}`;
      if (u.streak > 0 && u.done !== yesterday && u.done !== today) {
        t = `[СИСТЕМА] ❌ Вчерашний ежедневный квест провален.\nСерия ${u.streak} дн. сгорела. Сегодня в игре тебя ждёт штрафная зона.\n\nВставай. Охотники падают, но поднимаются.`;
        u.streak = 0; await putU(env, id, u);
      } else if (u.streak > 0) t += `\nСерия: <b>${u.streak} дн.</b> 🔥`;
      if (isMonday()) t += `\n\n${bossText()}`;
      return send(env, id, t + gameLink(env));
    }
    if (hour === 14) {
      if (u.done === today) return;
      return send(env, id, `⚠️ <b>[СИСТЕМА] Срочный квест</b>\n${pick(EMQ)}\n\nУ тебя 1 час. Награда в игре ×5.`);
    }
    if (hour === 20) {
      if (u.done === today) return;
      return send(env, id, `🌆 До полуночи 4 часа. Ежедневка не закрыта.\n${u.streak > 0 ? `Серия <b>${u.streak} дн.</b> под угрозой.` : 'Начни серию сегодня.'}${gameLink(env)}`);
    }
    if (hour === 23) {
      if (u.done === today) return;
      return send(env, id, `🌙 <b>Последний час.</b>\nНе закроешь ежедневку — ${u.streak > 0 ? `серия ${u.streak} дн. сгорит и ` : ''}завтра откроется штрафная зона.\n\nДаже 10 отжиманий лучше, чем ничего.`);
    }
  });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/webhook' && req.method === 'POST') {
      if (req.headers.get('X-Telegram-Bot-Api-Secret-Token') !== env.WEBHOOK_SECRET) return new Response('forbidden', { status: 403 });
      const update = await req.json().catch(() => null);
      if (update) { try { await handle(update, env); } catch (e) { console.log(e); } }
      return new Response('ok');
    }
    return new Response('Система работает.');
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runCron(event.cron, env));
  },
};
