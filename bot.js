import { Telegraf } from 'telegraf';
import http from 'http';

const TG_TOKEN = process.env.TELEGRAM_TOKEN;
const API_KEY = process.env.OCTA_API_KEY;
const API_URL = "https://octavapi.site/v1/chat/completions";
const MODEL = "gpt-6.2-sol";

// Создаем бота
const bot = new Telegraf(TG_TOKEN);

// Здесь храним историю сообщений каждого пользователя
const history = {};

bot.start((ctx) => ctx.reply('Привет! Я твой ИИ-собеседник. Напиши мне что-нибудь!'));

bot.command('reset', (ctx) => {
  const chatId = ctx.chat.id;
  // Удаляем историю для этого пользователя
  delete history[chatId]; 
  ctx.reply('🧠 Память очищена! О чём поговорим теперь?');
});

// Если хочешь, чтобы сброс работал и по обычному тексту "сброс" или "забудь всё":
bot.hears(['сброс', 'забудь всё', 'новый чат'], (ctx) => {
  const chatId = ctx.chat.id;
  delete history[chatId];
  ctx.reply('🧠 Память очищена! Начинаем с чистого листа.');
});

bot.on('text', async (ctx) => {
  const chatId = ctx.chat.id;
  const text = ctx.message.text;

  // Инициализируем память
  if (!history[chatId]) {
    history[chatId] = [
      { role: "system", content: "Ты — умный, дружелюбный и эрудированный ИИ-собеседник. Отвечай живо, интересно и по делу." }
    ];
  }

  history[chatId].push({ role: "user", content: text });

  // Ограничиваем историю
  if (history[chatId].length > 21) {
    history[chatId] = [history[chatId][0], ...history[chatId].slice(-20)];
  }

  await ctx.sendChatAction('typing'); // Показываем "печатает..."

  try {
    const response = await fetch(API_URL, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: MODEL,
        messages: history[chatId],
        temperature: 0.8,
        max_tokens: 5000
      })
    });

    const data = await response.json();
    
    if (!response.ok) throw new Error(data.error?.message || "Ошибка API");

    const reply = data.choices[0].message.content;
    history[chatId].push({ role: "assistant", content: reply });

    // Отправляем ответ
    await ctx.reply(reply);

  } catch (error) {
    console.error("Ошибка:", error.message);
    await ctx.reply("Произошла ошибка при обращении к ИИ.");
  }
});

// Запускаем бота
bot.launch().then(() => {
  console.log("Бот запущен и готов к общению!");
});

// Фейковый веб-сервер, чтобы Render не выключал бота
http.createServer((req, res) => {
  res.write("Бот работает");
  res.end();
}).listen(process.env.PORT || 8080);
