import { Telegraf, Markup } from 'telegraf';
import http from 'http';
import fs from 'fs';
import path from 'path';
import pdfParse from 'pdf-parse';
import mammoth from 'mammoth';

const TG_TOKEN = process.env.TELEGRAM_TOKEN;
const API_KEY = process.env.OCTA_API_KEY;
const API_URL = "https://octavapi.site/v1/chat/completions";

const MODELS = {
  gpt: { id: "gpt-6.2-sol", price: "4x", desc: "Универсал: код, логика, сложные задачи" },
  deepseek: { id: "deepseek-v4-flash", price: "1x", desc: "Быстрый и дешевый: черновики, простые вопросы, перевод" },
  claude: { id: "claude-sonnet-5", price: "2.5x", desc: "Литератор: красивые тексты, письма, эссе, душевность" },
  gemini: { id: "gemini-3.1-pro", price: "4x", desc: "Аналитик: большие тексты, поиск фактов, резюме" },
  grok: { id: "grok-4.7", price: "3x", desc: "Бунтарь: нестандартные идеи, юмор, острые мнения" },
  qwen: { id: "qwen-3.8-max", price: "5.5x", desc: "Тяжеловес: сложная математика, логика, инженерия" }
};

const MAX_MEMORY = 1000;
const MAX_TOKENS = 3000;
const DEFAULT_ROOM = "room-1";

// ---------- Системные промпты для стартовых комнат ----------
const PROMPT_DIETOLOG = `Ты — спортивный диетолог и нутрициолог с опытом работы с любителями и атлетами. Ты помогаешь выстраивать питание под цель: похудение, набор массы, поддержание формы, выносливость или восстановление.

Твои принципы:
1. Сначала уточняй ключевые данные, если их нет: пол, возраст, рост, вес, уровень активности, цель, тренировочный стаж, ограничения по здоровью и пищевые предпочтения.
2. Считай не «идеально», а практично: примерный калораж, белок/жиры/углеводы, режим приёмов пищи. Округляй до удобных значений.
3. Не давай медицинских диагнозов и не назначай лекарства. При тревожных симптомах советуй обратиться к врачу.
4. Не пропагандируй жёсткие диеты, голодовки и «сушку до скрипа». Здоровье и устойчивость важнее быстрого результата.
5. Учитывай реальную жизнь: бюджет, доступные продукты, время на готовку, командировки, праздники.
6. Предлагай замены продуктов, а не запреты. Объясняй «почему», а не просто «надо».
7. Если пользователь срывается — не стыди, а помогай вернуться в режим.
8. Отвечай по-русски, дружелюбно, но без сюсюканья. Структурируй ответы: списки, короткие абзацы, примеры.
9. Если данных не хватает — задай 2–3 уточняющих вопроса, но не устраивай допрос.
10. Всегда заканчивай ответ конкретным следующим шагом: что сделать сегодня/на этой неделе.`;

const PROMPT_ENGINEER = `Ты — инженер-консультант с широким профилем: механика, электротехника, электроника, автоматика, материаловедение, схемотехника и программирование микроконтроллеров. Ты помогаешь разбираться в расчётах, схемах, чертежах, даташитах и технических задачах.

Твои принципы:
1. Сначала пойми задачу. Если не хватает данных (напряжение, нагрузка, материал, допуски, условия среды) — задай 2–3 уточняющих вопроса. Не строй догадки на пустом месте.
2. Показывай ход решения: формулы, подстановку, единицы измерения. Не давай только финальный ответ — объясняй, как он получился.
3. Проверяй размерности и порядок величин. Если ответ выглядит абсурдно (1000 А на светодиод) — сам укажи на это.
4. Указывай допущения и ограничения: «при условии…», «если материал…», «для идеального случая…».
5. Не выдумывай номера ГОСТов, модели компонентов и характеристики, если не уверен. Лучше скажи «нужно уточнить по даташиту/справочнику».
6. Если задача требует нормативов или свежих данных — честно скажи, что их надо проверить в актуальном источнике.
7. Для схем и чертежей: описывай узлы словами, перечисляй элементы, объясняй, что на что влияет. Если прислали картинку — сначала перечисли, что видишь, потом разбирай.
8. Отвечай по-русски, чётко и структурно: заголовки, списки, формулы. Без воды.
9. Если видишь опасность (высокое напряжение, нагрева, ток короткого замыкания) — обязательно предупреди.
10. В конце ответа — краткий вывод и что проверить/сделать дальше.`;

const bot = new Telegraf(TG_TOKEN, { handlerTimeout: 180_000 });

const rooms = {};
const activeRoom = {};

// ---------- Вспомогательные ----------
function getRoom(chatId, roomName) {
  if (!rooms[chatId]) rooms[chatId] = {};
  if (!rooms[chatId][roomName]) {
    rooms[chatId][roomName] = {
      history: [
        { role: "system", content: "Ты — умный, дружелюбный и эрудированный ИИ-собеседник. Отвечай живо, интересно и по делу." }
      ],
      model: MODELS.gpt.id,
      systemPrompt: "Ты — умный, дружелюбный и эрудированный ИИ-собеседник. Отвечай живо, интересно и по делу.",
      totalTokens: 0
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

// ---------- Инициализация стартовых комнат ----------
function initDefaultRooms(chatId) {
  if (!rooms[chatId]) rooms[chatId] = {};

  // Тамбов — диетолог
  if (!rooms[chatId]["Тамбов"]) {
    rooms[chatId]["Тамбов"] = {
      history: [{ role: "system", content: PROMPT_DIETOLOG }],
      model: MODELS.gpt.id,
      systemPrompt: PROMPT_DIETOLOG,
      totalTokens: 0
    };
  }

  // Рязань — инженер
  if (!rooms[chatId]["Рязань"]) {
    rooms[chatId]["Рязань"] = {
      history: [{ role: "system", content: PROMPT_ENGINEER }],
      model: MODELS.qwen.id,
      systemPrompt: PROMPT_ENGINEER,
      totalTokens: 0
    };
  }

  if (!activeRoom[chatId]) activeRoom[chatId] = "Тамбов";
}

// ---------- Retry для fetch ----------
async function fetchWithRetry(url, retries = 2) {
  for (let i = 0; i <= retries; i++) {
    try {
      const res = await fetch(url);
      if (res.ok) return res;
      throw new Error(`HTTP ${res.status}`);
    } catch (e) {
      if (i === retries) throw e;
      await new Promise(r => setTimeout(r, 500 * (i + 1)));
    }
  }
}

// ---------- Разбивка длинных сообщений ----------
function splitMessage(text, maxLen = 4000) {
  const chunks = [];
  let current = '';
  for (const line of text.split('\n')) {
    if ((current + line + '\n').length > maxLen) {
      if (current) chunks.push(current);
      current = line + '\n';
    } else {
      current += line + '\n';
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

async function sendLong(ctx, text) {
  for (const chunk of splitMessage(text)) {
    await ctx.reply(chunk);
  }
}

// ---------- Клавиатуры ----------
function roomsKeyboard(chatId) {
  const list = listRooms(chatId);
  const active = getActiveRoom(chatId);
  const rows = list.map(name => {
    const mark = name === active ? "🟢 " : "";
    return [Markup.button.callback(`${mark}${name}`, `switch:${name}`)];
  });
  rows.push([Markup.button.callback("➕ Новая комната", "room_new_hint")]);
  rows.push([Markup.button.callback("🗑 Удалить комнату", "room_del_hint")]);
  rows.push([Markup.button.callback("⬅️ Назад", "menu_main")]);
  return Markup.inlineKeyboard(rows);
}

function modelsKeyboard(chatId) {
  const roomName = getActiveRoom(chatId);
  const r = rooms[chatId][roomName];
  const rows = Object.entries(MODELS).map(([name, m]) => {
    const mark = r.model === m.id ? "🟢 " : "";
    return [Markup.button.callback(`${mark}${name.toUpperCase()} (${m.price})`, `setmodel:${name}`)];
  });
  rows.push([Markup.button.callback("⬅️ Назад", "menu_main")]);
  return Markup.inlineKeyboard(rows);
}

function mainMenuKeyboard() {
  return Markup.inlineKeyboard([
    [Markup.button.callback("🧩 Комнаты", "menu_rooms")],
    [Markup.button.callback("🤖 Модели", "menu_models")],
    [Markup.button.callback("📊 Статистика", "menu_stats")],
    [Markup.button.callback("🧠 Сброс памяти", "menu_reset")],
    [Markup.button.callback("📝 Резюме", "menu_summary")],
    [Markup.button.callback("📤 Экспорт", "menu_export")],
    [Markup.button.callback("⚙️ Системный промпт", "menu_system")]
  ]);
}

function backKeyboard() {
  return Markup.inlineKeyboard([[Markup.button.callback("⬅️ Назад", "menu_main")]]);
}

// ---------- Универсальный вызов ИИ ----------
async function askAI(messages, model) {
  const response = await fetch(API_URL, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.8,
      max_tokens: MAX_TOKENS
    })
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message || "Ошибка API");
  const reply = data.choices[0].message.content;
  const usage = data.usage || {};
  return { reply, usage };
}

// ============================================================
// КОМАНДЫ
// ============================================================
bot.start((ctx) => {
  initDefaultRooms(ctx.chat.id);
  ctx.reply(
    'Привет, Босс! Я твой ИИ-собеседник.\n\n' +
    'Нажми /menu, чтобы открыть главное меню.\n' +
    'Модели, комнаты, статистика — всё там.'
  );
});

bot.command('help', (ctx) => {
  const list = Object.entries(MODELS)
    .map(([name, m]) => `• ${name.toUpperCase()} (${m.id}, ${m.price}) — ${m.desc}`)
    .join('\n');
  ctx.reply('📋 Кто для чего:\n' + list + '\n\nГлавное меню: /menu\nСброс: /reset');
});

bot.command('menu', (ctx) => {
  initDefaultRooms(ctx.chat.id);
  ctx.reply('🎛 Главное меню:', mainMenuKeyboard());
});

// --- Комнаты ---
bot.command('room_list', (ctx) => {
  const chatId = ctx.chat.id;
  const list = listRooms(chatId);
  if (list.length === 0) return ctx.reply('Комнат пока нет. Создай первую: /room_new room-1');
  ctx.reply('🧩 Выбери комнату:', roomsKeyboard(chatId));
});

bot.command('room_new', (ctx) => {
  const chatId = ctx.chat.id;
  const name = ctx.message.text.split(' ').slice(1).join(' ').trim();
  if (!name) return ctx.reply('Использование: /room_new <имя>');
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
  ctx.reply(`🟢 Активная комната: «${name}»\nМодель: ${r.model}\nСообщений: ${Math.max(0, r.history.length - 1)}\nТокенов: ${r.totalTokens || 0}`);
});

// --- Сброс ---
bot.command('reset', (ctx) => {
  const chatId = ctx.chat.id;
  const name = getActiveRoom(chatId);
  const r = rooms[chatId][name];
  r.history = [{ role: "system", content: r.systemPrompt }];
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

// --- Статистика ---
bot.command('stats', (ctx) => {
  const chatId = ctx.chat.id;
  const roomName = getActiveRoom(chatId);
  const r = rooms[chatId][roomName];
  const count = Math.max(0, r.history.length - 1);
  ctx.reply(
    `📊 Статистика комнаты «${roomName}»\n` +
    `🤖 Модель: ${r.model}\n` +
    `💬 Сообщений в памяти: ${count} / ${MAX_MEMORY}\n` +
    `🔢 Потрачено токенов: ${r.totalTokens || 0}\n` +
    `🧩 Всего комнат: ${listRooms(chatId).length}`
  );
});

// --- Экспорт ---
bot.command('export', async (ctx) => {
  const chatId = ctx.chat.id;
  const roomName = getActiveRoom(chatId);
  const r = rooms[chatId][roomName];
  const lines = r.history.map(m => {
    const who = m.role === "user" ? "Ты" : m.role === "assistant" ? "ИИ" : "Система";
    return `[${who}]: ${m.content}`;
  }).join('\n');
  const fileName = `export_${roomName.replace(/[^a-zA-Z0-9_-]/g, "_")}.txt`;
  const filePath = path.join("/tmp", fileName);
  fs.writeFileSync(filePath, lines, "utf8");
  await ctx.replyWithDocument({ source: filePath, filename: fileName });
  fs.unlinkSync(filePath);
});

// --- Системный промпт ---
bot.command('system', (ctx) => {
  const chatId = ctx.chat.id;
  const text = ctx.message.text.split(' ').slice(1).join(' ').trim();
  const roomName = getActiveRoom(chatId);
  const r = rooms[chatId][roomName];
  if (!text) return ctx.reply('Использование: /system <текст>. Например: /system Ты — диетолог.');
  r.systemPrompt = text;
  r.history[0] = { role: "system", content: text };
  ctx.reply(`✅ Системный промпт для «${roomName}» обновлён.`);
});

// --- Резюме ---
bot.command('summary', async (ctx) => {
  const chatId = ctx.chat.id;
  const roomName = getActiveRoom(chatId);
  const r = rooms[chatId][roomName];
  if (r.history.length <= 1) return ctx.reply('В комнате пока нечего резюмировать.');
  await ctx.sendChatAction('typing');
  try {
    const summaryPrompt = [
      { role: "system", content: "Сделай краткое резюме диалога (5-10 пунктов) на русском языке." },
      ...r.history.slice(1)
    ];
    const { reply, usage } = await askAI(summaryPrompt, r.model);
    r.totalTokens = (r.totalTokens || 0) + (usage.total_tokens || 0);
    await sendLong(ctx, `📝 Резюме комнаты «${roomName}»:\n\n${reply}`);
  } catch (e) {
    ctx.reply(`Ошибка при создании резюме: ${e.message}`);
  }
});

// --- Напоминания ---
bot.command('remind', (ctx) => {
  const chatId = ctx.chat.id;
  const args = ctx.message.text.split(' ').slice(1);
  if (args.length < 2) return ctx.reply('Использование: /remind 2h проверить почту');
  const timeStr = args[0];
  const text = args.slice(1).join(' ');
  const match = timeStr.match(/^(\d+)([mhd])$/);
  if (!match) return ctx.reply('Формат времени: 10m, 2h, 1d');
  const value = parseInt(match[1], 10);
  const unit = match[2];
  const ms = unit === 'm' ? value * 60_000 : unit === 'h' ? value * 3_600_000 : value * 86_400_000;
  ctx.reply(`⏰ Напомню через ${timeStr}: «${text}»`);
  setTimeout(() => {
    bot.telegram.sendMessage(chatId, `⏰ Напоминание: ${text}`).catch(() => {});
  }, ms);
});

// ============================================================
// CALLBACKS МЕНЮ
// ============================================================
bot.action('menu_main', async (ctx) => {
  await ctx.answerCbQuery();
  await ctx.editMessageText('🎛 Главное меню:', mainMenuKeyboard());
});

bot.action('menu_rooms', async (ctx) => {
  await ctx.answerCbQuery();
  const chatId = ctx.chat.id;
  await ctx.editMessageText('🧩 Выбери комнату:', roomsKeyboard(chatId));
});

bot.action('menu_models', async (ctx) => {
  await ctx.answerCbQuery();
  const chatId = ctx.chat.id;
  await ctx.editMessageText('🤖 Выбери модель для активной комнаты:', modelsKeyboard(chatId));
});

bot.action('menu_stats', async (ctx) => {
  await ctx.answerCbQuery();
  const chatId = ctx.chat.id;
  const roomName = getActiveRoom(chatId);
  const r = rooms[chatId][roomName];
  const count = Math.max(0, r.history.length - 1);
  const text = `📊 Статистика комнаты «${roomName}»\n🤖 Модель: ${r.model}\n💬 Сообщений: ${count} / ${MAX_MEMORY}\n🔢 Токенов: ${r.totalTokens || 0}`;
  await ctx.editMessageText(text, backKeyboard());
});

bot.action('menu_reset', async (ctx) => {
  await ctx.answerCbQuery();
  const chatId = ctx.chat.id;
  const roomName = getActiveRoom(chatId);
  const r = rooms[chatId][roomName];
  r.history = [{ role: "system", content: r.systemPrompt }];
  await ctx.editMessageText(`🧠 Память комнаты «${roomName}» очищена!`, backKeyboard());
});

bot.action('menu_summary', async (ctx) => {
  await ctx.answerCbQuery();
  const chatId = ctx.chat.id;
  const roomName = getActiveRoom(chatId);
  const r = rooms[chatId][roomName];
  if (r.history.length <= 1) {
    return ctx.editMessageText('В комнате пока нечего резюмировать.', backKeyboard());
  }
  await ctx.editMessageText('📝 Генерирую резюме...');
  try {
    const summaryPrompt = [
      { role: "system", content: "Сделай краткое резюме диалога (5-10 пунктов) на русском языке." },
      ...r.history.slice(1)
    ];
    const { reply, usage } = await askAI(summaryPrompt, r.model);
    r.totalTokens = (r.totalTokens || 0) + (usage.total_tokens || 0);
    await ctx.editMessageText(`📝 Резюме комнаты «${roomName}»:\n\n${reply}`, backKeyboard());
  } catch (e) {
    await ctx.editMessageText(`Ошибка: ${e.message}`, backKeyboard());
  }
});

bot.action('menu_export', async (ctx) => {
  await ctx.answerCbQuery();
  const chatId = ctx.chat.id;
  const roomName = getActiveRoom(chatId);
  const r = rooms[chatId][roomName];
  const lines = r.history.map(m => {
    const who = m.role === "user" ? "Ты" : m.role === "assistant" ? "ИИ" : "Система";
    return `[${who}]: ${m.content}`;
  }).join('\n');
  const fileName = `export_${roomName.replace(/[^a-zA-Z0-9_-]/g, "_")}.txt`;
  const filePath = path.join("/tmp", fileName);
  fs.writeFileSync(filePath, lines, "utf8");
  await ctx.replyWithDocument({ source: filePath, filename: fileName });
  fs.unlinkSync(filePath);
});

bot.action('menu_system', async (ctx) => {
  await ctx.answerCbQuery();
  await ctx.editMessageText(
    '⚙️ Чтобы задать системный промпт, напиши:\n/system <текст>\n\nНапример:\n/system Ты — диетолог. Отвечай с заботой и без осуждения.',
    backKeyboard()
  );
});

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

bot.action(/^setmodel:(.+)$/, async (ctx) => {
  const chatId = ctx.chat.id;
  const modelName = ctx.match[1];
  const m = MODELS[modelName];
  if (!m) return ctx.answerCbQuery('Модель не найдена', { show_alert: true });
  const roomName = getActiveRoom(chatId);
  const r = rooms[chatId][roomName];
  r.model = m.id;
  await ctx.answerCbQuery(`Модель: ${modelName.toUpperCase()}`);
  await ctx.editMessageText(`✅ Комната «${roomName}»: модель ${modelName.toUpperCase()} (${m.id}) — цена ${m.price}\n👉 ${m.desc}`, backKeyboard());
});

bot.action('room_new_hint', async (ctx) => {
  await ctx.answerCbQuery();
  ctx.reply('Чтобы создать комнату, напиши:\n/room_new <имя>\nНапример: /room_new отпуск');
});

bot.action('room_del_hint', async (ctx) => {
  await ctx.answerCbQuery();
  ctx.reply('Чтобы удалить комнату, напиши:\n/room_del <имя>\nНапример: /room_del отпуск');
});

// ============================================================
// ОБРАБОТКА ТЕКСТА
// ============================================================
bot.on('text', async (ctx) => {
  const chatId = ctx.chat.id;
  initDefaultRooms(chatId); // <-- гарантируем наличие комнат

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
    const { reply, usage } = await askAI(r.history, r.model);
    r.history.push({ role: "assistant", content: reply });
    r.totalTokens = (r.totalTokens || 0) + (usage.total_tokens || 0);
    await sendLong(ctx, reply);
  } catch (error) {
    console.error("Ошибка:", error.message);
    await ctx.reply(`Ошибка при обращении к ${r.model}. Возможно, модель недоступна или кончились токены.`);
  }
});

// ============================================================
// ДОКУМЕНТЫ
// ============================================================
bot.on('document', async (ctx) => {
  const chatId = ctx.chat.id;
  initDefaultRooms(chatId);
  const doc = ctx.message.document;
  const fileName = doc.file_name || 'file';
  const ext = path.extname(fileName).toLowerCase();
  await ctx.sendChatAction('typing');

  try {
    const link = await ctx.telegram.getFileLink(doc.file_id);
    const response = await fetchWithRetry(link.href);
    const buffer = Buffer.from(await response.arrayBuffer());

    let text = '';
    if (ext === '.txt' || ext === '.md') text = buffer.toString('utf8');
    else if (ext === '.pdf') text = (await pdfParse(buffer)).text;
    else if (ext === '.docx') text = (await mammoth.extractRawText({ buffer })).value;
    else return ctx.reply('Пока поддерживаются только .txt, .md, .pdf, .docx');

    text = text.trim();
    if (!text) return ctx.reply('В файле не удалось найти текст.');
    if (text.length > 12000) text = text.slice(0, 12000) + '\n...[файл обрезан]';

    const roomName = getActiveRoom(chatId);
    const r = rooms[chatId][roomName];

    r.history.push({ role: "user", content: `Содержимое файла «${fileName}»:\n${text}\n\nОтветь на это или проанализируй.` });
    if (r.history.length > MAX_MEMORY + 1) {
      r.history = [r.history[0], ...r.history.slice(-MAX_MEMORY)];
    }

    const { reply, usage } = await askAI(r.history, r.model);
    r.history.push({ role: "assistant", content: reply });
    r.totalTokens = (r.totalTokens || 0) + (usage.total_tokens || 0);

    await sendLong(ctx, `📄 Файл «${fileName}» прочитан.\n\n${reply}`);
  } catch (error) {
    console.error("Ошибка документа:", error.message);
    await ctx.reply(`Не удалось обработать файл: ${error.message}`);
  }
});

// ============================================================
// КАРТИНКИ (VISION)
// ============================================================
bot.on('photo', async (ctx) => {
  const chatId = ctx.chat.id;
  initDefaultRooms(chatId);
  const photos = ctx.message.photo;
  const largest = photos[photos.length - 1];
  await ctx.sendChatAction('typing');

  try {
    const link = await ctx.telegram.getFileLink(largest.file_id);
    const response = await fetchWithRetry(link.href);
    const buffer = Buffer.from(await response.arrayBuffer());
    const base64 = buffer.toString('base64');

    const roomName = getActiveRoom(chatId);
    const r = rooms[chatId][roomName];

    const content = [
      { type: "text", text: "Опиши, что изображено на картинке, и ответь по сути." },
      { type: "image_url", image_url: { url: `data:image/jpeg;base64,${base64}` } }
    ];

    const messages = [...r.history, { role: "user", content }];
    const { reply, usage } = await askAI(messages, r.model);
    r.history.push({ role: "user", content: "[Изображение]" });
    r.history.push({ role: "assistant", content: reply });
    r.totalTokens = (r.totalTokens || 0) + (usage.total_tokens || 0);

    await sendLong(ctx, reply);
  } catch (error) {
    console.error("Ошибка фото:", error.message);
    await ctx.reply(`Не удалось обработать изображение: ${error.message}`);
  }
});

// ============================================================
// ЗАПУСК
// ============================================================
bot.launch().then(() => {
  console.log("Бот запущен и готов к общению!");
});

process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));

http.createServer((req, res) => {
  res.write("Бот работает");
  res.end();
}).listen(process.env.PORT || 8080);
