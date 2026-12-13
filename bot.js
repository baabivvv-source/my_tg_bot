import { Telegraf } from 'telegraf';
import http from 'http';

const TG_TOKEN = process.env.TELEGRAM_TOKEN;
const API_KEY = process.env.OCTA_API_KEY;
const API_URL = "https://octavapi.site/v1/chat/completions";

// Доступные модели
const MODELS = {
  gpt: "gpt-6.2-sol",       // Самая умная, 4x
  deepseek: "deepseek-v4-flash", // Дешевая и быстрая, 1x
  claude: "claude-sonnet-5"    // Отличный литературный стиль, 2.5x
};

const bot = new Telegraf(TG_TOKEN);
const history = {};
const userModels = {}; // Здесь храним выбранную модель для каждого чата

bot.start((ctx) => {
  ctx.reply('Привет! Я твой ИИ-собеседник.\nВыбери модель командой:\n/model_gpt (умная)\n/model_deepseek (быстрая)\n/model_claude (для текстов)');
});

// Сброс памяти
bot.command('reset', (ctx) => {
  delete history[ctx.chat.id];
  ctx.reply('🧠 Память очищена!');
});

// Переключение моделей
['gpt', 'deepseek', 'claude'].forEach(modelName => {
  bot.command(`model_${modelName}`, (ctx) => {
    userModels[ctx.chat.id] = MODELS[modelName];
    ctx.reply(`✅ Модель переключена на: ${modelName.toUpperCase()} (${MODELS[modelName]})`);
  });
});

bot.on('text', async (ctx) => {
  const chatId = ctx.chat.id;
  const text = ctx.message.text;

  // Игнорируем команды, чтобы они не отправлялись в ИИ
  if (text.startsWith('/')) return; 

  // Если модель не выбрана, ставим GPT по умолчанию
  const currentModel = userModels[chatId] || MODELS.gpt;

  if (!history[chatId]) {
    history[chatId] = [
      { role: "system", content: "Ты — умный, дружелюбный и эрудированный ИИ-собеседник. Отвечай живо, интересно и по делу." }
    ];
  }

  history[chatId].push({ role: "user", content: text });

  if (history[chatId].length > 21) {
    history[chatId] = [history[chatId][0], ...history[chatId].slice(-20)];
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
        model: currentModel, // Используем выбранную модель
        messages: history[chatId],
        temperature: 0.8,
        max_tokens: 2500
      })
    });

    const data = await response.json();
    
    if (!response.ok) throw new Error(data.error?.message || "Ошибка API");

    const reply = data.choices[0].message.content;
    history[chatId].push({ role: "assistant", content: reply });

    await ctx.reply(reply);

  } catch (error) {
    console.error("Ошибка:", error.message);
    await ctx.reply(`Ошибка при обращении к ${currentModel}. Возможно, модель недоступна в OctaAPI.`);
  }
});

bot.launch().then(() => {
  console.log("Бот запущен и готов к общению!");
});

http.createServer((req, res) => {
  res.write("Бот работает");
  res.end();
}).listen(process.env.PORT || 8080);
