import { Telegraf } from 'telegraf';
import http from 'http';

const TG_TOKEN = process.env.TELEGRAM_TOKEN;
const API_KEY = process.env.OCTA_API_KEY;
const API_URL = "https://octavapi.site/v1/chat/completions";

// ============================================================
// ОТРЯД МОДЕЛЕЙ (с ценами и рекомендациями)
// ============================================================
const MODELS = {
  // Универсальный солдат: логика, код, сложные задачи
  gpt: { 
    id: "gpt-6.2-sol", 
    price: "4x",
    desc: "Универсал: код, логика, сложные задачи"
  },
  // Самый дешевый и быстрый: болтовня, черновики, перевод
  deepseek: { 
    id: "deepseek-v4-flash", 
    price: "1x",
    desc: "Быстрый и дешевый: черновики, простые вопросы, перевод"
  },
  // Король текстов: литература, письма, стиль
  claude: { 
    id: "claude-sonnet-5", 
    price: "2.5x",
    desc: "Литератор: красивые тексты, письма, эссе, душевность"
  },
  // Работа с большими текстами и данными
  gemini: { 
    id: "gemini-3.1-pro", 
    price: "4x",
    desc: "Аналитик: большие тексты, поиск фактов, резюме"
  },
  // Смелый и нестандартный ответ
  grok: { 
    id: "grok-4.7", 
    price: "3x",
    desc: "Бунтарь: нестандартные идеи, юмор, острые мнения"
  },
  // Тяжеловес: самые сложные вычисления и рассуждения
  qwen: { 
    id: "qwen-3.8-max", 
    price: "5.5x",
    desc: "Тяжеловес: сложная математика, логика, инженерия"
  }
};

// Лимиты
const MAX_MEMORY = 50;
const MAX_TOKENS = 3000;

const bot = new Telegraf(TG_TOKEN, {
  handlerTimeout: 180_000
});
const history = {};
const userModels = {};

// Приветствие и памятка
bot.start((ctx) => {
  ctx.reply(
    'Привет, Босс! Я твой ИИ-собеседник.\n\n' +
    '📋 Памятка по моделям (кому что доверять):\n' +
    '/model_gpt — GPT (4x): универсал, код, логика\n' +
    '/model_deepseek — DeepSeek (1x): быстрый и дешёвый\n' +
    '/model_claude — Claude (2.5x): тексты, письма, душевность\n' +
    '/model_gemini — Gemini (4x): большие тексты, анализ\n' +
    '/model_grok — Grok (3x): креатив, юмор, нестандарт\n' +
    '/model_qwen — Qwen (5.5x): сложная математика и логика\n\n' +
    'Сбросить память: /reset'
  );
});

// Подробная памятка
bot.command('help', (ctx) => {
  const list = Object.entries(MODELS)
    .map(([name, m]) => `• ${name.toUpperCase()} (${m.id}, ${m.price}) — ${m.desc}`)
    .join('\n');
  ctx.reply('📋 Кто для чего:\n' + list + '\n\nСброс памяти: /reset');
});

// Сброс памяти
bot.command('reset', (ctx) => {
  delete history[ctx.chat.id];
  ctx.reply('🧠 Память очищена! Начинаем с чистого листа.');
});

// Переключение моделей
Object.keys(MODELS).forEach(modelName => {
  bot.command(`model_${modelName}`, (ctx) => {
    const m = MODELS[modelName];
    userModels[ctx.chat.id] = m.id;
    ctx.reply(`✅ Модель: ${modelName.toUpperCase()} (${m.id}) — цена ${m.price}\n👉 ${m.desc}`);
  });
});

bot.on('text', async (ctx) => {
  const chatId = ctx.chat.id;
  const text = ctx.message.text;

  if (text.startsWith('/')) return;

  const currentModel = userModels[chatId] || MODELS.gpt.id;

  if (!history[chatId]) {
    history[chatId] = [
      { role: "system", content: "Ты — умный, дружелюбный и эрудированный ИИ-собеседник. Отвечай живо, интересно и по делу." }
    ];
  }

  history[chatId].push({ role: "user", content: text });

  if (history[chatId].length > MAX_MEMORY + 1) {
    history[chatId] = [history[chatId][0], ...history[chatId].slice(-MAX_MEMORY)];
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
        model: currentModel,
        messages: history[chatId],
        temperature: 0.8,
        max_tokens: MAX_TOKENS
      })
    });

    const data = await response.json();
    
    if (!response.ok) throw new Error(data.error?.message || "Ошибка API");

    const reply = data.choices[0].message.content;
    history[chatId].push({ role: "assistant", content: reply });

    await ctx.reply(reply);

  } catch (error) {
    console.error("Ошибка:", error.message);
    await ctx.reply(`Ошибка при обращении к ${currentModel}. Возможно, модель недоступна или кончились токены.`);
  }
});

bot.launch().then(() => {
  console.log("Бот запущен и готов к общению!");
});

// Фейковый веб-сервер для Render
http.createServer((req, res) => {
  res.write("Бот работает");
  res.end();
}).listen(process.env.PORT || 8080);
