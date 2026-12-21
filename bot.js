import { Telegraf, Markup } from 'telegraf';
import http from 'http';

const TG_TOKEN = process.env.TELEGRAM_TOKEN;
const API_KEY = process.env.OCTA_API_KEY;
const API_URL = "https://octavapi.site/v1/chat/completions";

const MODELS = {
  gpt: { id: "gpt-6.2-sol", price: "4x", desc: "Универсал: код, логика, сложные задачи" },
  deepseek: { id: "deepseek-v4-flash-uncensored", price: "1x", desc: "Быстрый и дешевый: черновики, простые вопросы, перевод" },
  claude: { id: "claude-sonnet-5", price: "2.5x", desc: "Литератор: красивые тексты, письма, эссе, душевность" },
  gemini: { id: "gemini-3.1-pro", price: "4x", desc: "Аналитик: большие тексты, поиск фактов, резюме" },
  grok: { id: "grok-4.7", price: "3x", desc: "Бунтарь: нестандартные идеи, юмор, острые мнения" },
  qwen: { id: "qwen-3.8-max", price: "5.5x", desc: "Тяжеловес: сложная математика, логика, инженерия" }
};

const MAX_MEMORY = 1000;
const MAX_TOKENS = 3000;
const DEFAULT_ROOM = "room-1";

const bot = new Telegraf(TG_TOKEN, { handlerTimeout: 180_000 });

const rooms = {};
const activeRoom = {};

function getRoom(chatId, roomName) {
  if (!rooms[chatId]) rooms[chatId] = {};
  if (!rooms[chatId][roomName]) {
    rooms[chatId][roomName] = {
      history: [
        { role: "system", content: "Ты — умный, дружелюбный и эрудированный ИИ-собеседник. Отвечай живо, интересно и по делу." }
      ],
      model: MODELS.gpt.id
    };
  }
  return rooms[chatId][roomName];
}

function getActiveRoom(chatId) {
  if (!activeRoom[chatId]) {
    activeRoom[chatId] = DEFAULT_ROOM;
    getRoom(chatId, DEFAULT_ROOM);
  }
  return activeRoom[chatId];
}

function listRooms(chatId) {
  return rooms[chatId] ? Object.keys(rooms[chatId]) : [];
}

// ---------- Клавиатура комнат ----------
function roomsKeyboard(chatId) {
  const list = listRooms(chatId);
  const active = getActiveRoom(chatId);
  const rows = list.map(name => {
    const mark = name === active ? "🟢 " : "";
    return [Markup.button.callback(`${mark}${name}`, `switch:${name}`)];
  });
  rows.push([Markup.button.callback("➕ Новая комната", "room_new_hint")]);
  rows.push([Markup.button.callback("🗑 Удалить комнату", "room_del_hint")]);
  return Markup.inlineKeyboard(rows);
}

// ============================================================
// КОМАНДЫ
// ============================================================

bot.start((ctx) => {
  ctx.reply(
    'Привет, Босс! Я твой ИИ-собеседник.\n\n' +
    '🧩 Комнаты:\n' +
    '/room_list — меню комнат (кнопки)\n' +
    '/room_new <имя> — создать\n' +
    '/room <имя> — переключить\n' +
    '/room_del <имя> — удалить\n' +
    '/room_current — активная комната\n\n' +
    '🤖 Модели: /model_gpt, /model_deepseek, /model_claude, /model_gemini, /model_grok, /model_qwen\n\n' +
    'Сброс памяти комнаты: /reset'
  );
});

bot.command('help', (ctx) => {
  const list = Object.entries(MODELS)
    .map(([name, m]) => `• ${name.toUpperCase()} (${m.id}, ${m.price}) — ${m.desc}`)
    .join('\n');
  ctx.reply('📋 Кто для чего:\n' + list + '\n\nКомнаты: /room_list\nСброс: /reset');
});

// --- Комнаты (текстовые команды) ---
bot.command('room_list', (ctx) => {
  const chatId = ctx.chat.id;
  const list = listRooms(chatId);
  if (list.length === 0) return ctx.reply('Комнат пока нет. Создай первую: /room_new room-1');
  ctx.reply('🧩 Выбери комнату:', roomsKeyboard(chatId));
});

bot.command('room_new', (ctx) => {
  const chatId = ctx.chat.id;
  const name = ctx.message.text.split(' ').slice(1).join(' ').trim();
  if (!name) return ctx.reply('Использование: /room_new <имя> (например, /room_new room-2)');
  if (rooms[chatId] && rooms[chatId][name]) return ctx.reply(`Комната «${name}» уже существует.`);
  getRoom(chatId, name);
  activeRoom[chatId] = name;
  ctx.reply(`✅ Создана и активирована комната «${name}».`, roomsKeyboard(chatId));
});

bot.command('room', (ctx) => {
  const chatId = ctx.chat.id;
  const name = ctx.message.text.split(' ').slice(1).join(' ').trim();
  if (!name) return ctx.reply('Использование: /room <имя>');
  if (!rooms[chatId] || !rooms[chatId][name]) return ctx.reply(`Комнаты «${name}» нет. Список: /room_list`);
  activeRoom[chatId] = name;
  ctx.reply(`🟢 Переключено на комнату «${name}».`, roomsKeyboard(chatId));
});

bot.command('room_del', (ctx) => {
  const chatId = ctx.chat.id;
  const name = ctx.message.text.split(' ').slice(1).join(' ').trim();
  if (!name) return ctx.reply('Использование: /room_del <имя>');
  if (!rooms[chatId] || !rooms[chatId][name]) return ctx.reply(`Комнаты «${name}» нет.`);
  if (name === DEFAULT_ROOM) return ctx.reply('Нельзя удалить базовую комнату.');
  delete rooms[chatId][name];
  if (activeRoom[chatId] === name) activeRoom[chatId] = DEFAULT_ROOM;
  ctx.reply(`🗑 Комната «${name}» удалена.`, roomsKeyboard(chatId));
});

bot.command('room_current', (ctx) => {
  const chatId = ctx.chat.id;
  const name = getActiveRoom(chatId);
  const r = rooms[chatId][name];
  ctx.reply(`🟢 Активная комната: «${name}»\nМодель: ${r.model}\nСообщений в памяти: ${Math.max(0, r.history.length - 1)}`);
});

// --- Сброс ---
bot.command('reset', (ctx) => {
  const chatId = ctx.chat.id;
  const name = getActiveRoom(chatId);
  const r = rooms[chatId][name];
  r.history = [r.history[0]];
  ctx.reply(`🧠 Память комнаты «${name}» очищена!`);
});

// --- Модели ---
Object.keys(MODELS).forEach(modelName => {
  bot.command(`model_${modelName}`, (ctx) => {
    const chatId = ctx.chat.id;
    const roomName = getActiveRoom(chatId);
    const r = rooms[chatId][roomName];
    const m = MODELS[modelName];
    r.model = m.id;
    ctx.reply(`✅ Комната «${roomName}»: модель ${modelName.toUpperCase()} (${m.id}) — цена ${m.price}\n👉 ${m.desc}`);
  });
});

// ============================================================
// ИНЛАЙН-КНОПКИ (CALLBACK)
// ============================================================

// Переключение комнаты
bot.action(/^switch:(.+)$/, async (ctx) => {
  const chatId = ctx.chat.id;
  const name = ctx.match[1];
  if (!rooms[chatId] || !rooms[chatId][name]) {
    return ctx.answerCbQuery('Комната не найдена', { show_alert: true });
  }
  activeRoom[chatId] = name;
  await ctx.answerCbQuery(`Переключено на «${name}»`);
  await ctx.editMessageText(`🟢 Активная комната: «${name}»`, roomsKeyboard(chatId));
});

// Подсказка про создание
bot.action('room_new_hint', async (ctx) => {
  await ctx.answerCbQuery();
  ctx.reply('Чтобы создать комнату, напиши:\n/room_new <имя>\nНапример: /room_new отпуск');
});

// Подсказка про удаление
bot.action('room_del_hint', async (ctx) => {
  await ctx.answerCbQuery();
  ctx.reply('Чтобы удалить комнату, напиши:\n/room_del <имя>\nНапример: /room_del отпуск');
});

// ============================================================
// ОБРАБОТКА ТЕКСТА
// ============================================================
bot.on('text', async (ctx) => {
  const chatId = ctx.chat.id;
  const text = ctx.message.text;

  if (text.startsWith('/')) return;

  const roomName = getActiveRoom(chatId);
  const r = rooms[chatId][roomName];

  r.history.push({ role: "user", content: text });

  if (r.history.length > MAX_MEMORY + 1) {
    r.history = [r.history[0], ...r.history.slice(-MAX_MEMORY)];
  }

  await ctx.sendChatAction('typing');

  try {
    const response = await fetch(API_URL, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: r.model,
        messages: r.history,
        temperature: 0.8,
        max_tokens: MAX_TOKENS
      })
    });

    const data = await response.json();
    if (!response.ok) throw new Error(data.error?.message || "Ошибка API");

    const reply = data.choices[0].message.content;
    r.history.push({ role: "assistant", content: reply });

    await ctx.reply(reply);

  } catch (error) {
    console.error("Ошибка:", error.message);
    await ctx.reply(`Ошибка при обращении к ${r.model}. Возможно, модель недоступна или кончились токены.`);
  }
});

bot.launch().then(() => {
  console.log("Бот запущен и готов к общению!");
});

http.createServer((req, res) => {
  res.write("Бот работает");
  res.end();
}).listen(process.env.PORT || 8080);
