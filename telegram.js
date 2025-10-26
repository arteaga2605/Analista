// telegram.js
const TelegramBot = require('node-telegram-bot-api');
const axios = require('axios');
const fs = require('fs');
const config = require('./config');

const bot = new TelegramBot('7897536624:AAHHofbqCGckXmOCjnlt8oQ0EKS5hiGfIpE', { polling: false });
const CHAT_ID = '1551875559';

// Envía mensaje HTML
function enviar(msg) {
  bot.sendMessage(CHAT_ID, msg, { parse_mode: 'HTML' })
      .catch(err => console.error('Telegram error:', err.message));
}

// Envía imagen del gráfico (quickchart)
async function enviarImagen(symbol, signal, entry, sl, tp) {
  if (!config.telegram.sendChart) return;
  const url = 'https://quickchart.io/chart';
  const chart = {
    type: 'line',
    data: {
      labels: ['t-2', 't-1', 'now', 'TP', 'SL'],
      datasets: [{
        label: symbol,
        data: [entry * 0.98, entry * 0.99, entry, tp, sl],
        borderColor: signal.includes('LONG') ? 'green' : 'red',
        fill: false
      }]
    }
  };
  const imgUrl = `${url}?c=${encodeURIComponent(JSON.stringify(chart))}`;
  try {
    const imgBuffer = (await axios.get(imgUrl, { responseType: 'arraybuffer' })).data;
    bot.sendPhoto(CHAT_ID, imgBuffer, { caption: `Gráfico ${symbol}` });
  } catch (e) {
    console.error('Error imagen:', e.message);
  }
}

// Envía voz (mp3) cuando hay debilidad
function enviarVoz() {
  if (!config.telegram.sendVoice) return;
  if (!fs.existsSync(config.telegram.voiceFile)) return;
  bot.sendVoice(CHAT_ID, fs.readFileSync(config.telegram.voiceFile))
      .catch(err => console.error('Voice error:', err.message));
}

module.exports = { enviar, enviarImagen, enviarVoz };