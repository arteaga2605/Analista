// index.js
const config = require('./config');
const { fetchKlines, calculateIchimoku, checkSignals } = require('./analysis');
const { enviar, enviarImagen, enviarVoz } = require('./telegram');
const fs = require('fs');          // <-- AQUÍ ESTÁ LA IMPORTACIÓN QUE FALTABA
const csv = require('csv-parser');
const moment = require('moment');

const lastSent = {};
config.symbols.forEach(s => { lastSent[s] = null; });

/* ---------- Scanner ---------- */
async function runScanner() {
  const now = new Date();
  const timeStr = now.toLocaleTimeString('es-ES');
  console.clear();
  console.log(`Ichimoku-15M Scanner  ${timeStr}`);
  console.log('========================================');

  for (const symbol of config.symbols) {
    const klines = await fetchKlines(symbol);
    if (klines.length < config.limit - 50) {
      console.log(`[${symbol}] Sin datos.`);
      continue;
    }
    const data = calculateIchimoku(klines);
    const res = checkSignals(data);

    if (res.signal === 'LONG 🟢' || res.signal === 'SHORT 🔴') {
      const key = `${res.signal}-${res.price}`;
      if (lastSent[symbol] !== key) {
        lastSent[symbol] = key;
        let msg = `<b>🎯 Ichimoku-15M ENTRADA</b>\nSímbolo: <b>${symbol}</b>\nSeñal: <b>${res.signal}</b>\nEntrada: <code>${res.price}</code>\nSL: <code>${res.sl}</code>\nTP: <code>${res.tp}</code>`;
        if (res.weakness) { msg += `\n⚠️ ${res.weakness}`; enviarVoz(); }
        enviar(msg);
        enviarImagen(symbol, res.signal, res.price, res.sl, res.tp);
        console.log(`\n[${symbol}] ENTRADA ${res.signal}  E:${res.price}  SL:${res.sl}  TP:${res.tp}`);
      } else {
        console.log(`[${symbol}] (Señal ${res.signal} ya enviada)`);
      }
    } else {
      const last = data[data.length - 2];
      console.log(`[${symbol}] HOLD  P:${last.close.toFixed(4)}  T:${last.tenkan.toFixed(4)}  K:${last.kijun.toFixed(4)}`);
      lastSent[symbol] = null;
    }
  }
}

/* ---------- Métricas cada hora ---------- */
async function printMetrics() {
  if (!fs.existsSync(config.metrics.csvFile)) return;
  const trades = [];
  return new Promise((resolve) => {
    fs.createReadStream(config.metrics.csvFile)
      .pipe(csv())
      .on('data', (row) => trades.push(row))
      .on('end', () => {
        const last7 = trades.filter(t => moment(t.timestamp).isAfter(moment().subtract(7, 'days')));
        const wins = last7.filter(t => t.result === 'WIN').length;
        const total = last7.length;
        const winRate = total ? (wins / total * 100).toFixed(1) : '0.0';
        let maxDD = 0, peak = 0, dd = 0;
        last7.forEach(t => {
          const pnl = parseFloat(t.pnl);
          if (pnl > peak) peak = pnl;
          dd = peak - pnl;
          if (dd > maxDD) maxDD = dd;
        });
        let streak = 0;
        for (let i = trades.length - 1; i >= 0; i--) {
          if (trades[i].result === 'LOSS') streak++;
          else break;
        }
        const avgWin = last7.filter(t => t.result === 'WIN').reduce((a, t) => a + parseFloat(t.pnl), 0) / Math.max(wins, 1);
        const avgLoss = last7.filter(t => t.result === 'LOSS').reduce((a, t) => a + parseFloat(t.pnl), 0) / Math.max(total - wins, 1);
        const rr = Math.abs(avgWin / avgLoss);
        console.log('\n========== MÉTRICAS (7 días) ==========');
        console.log(`Trades: ${total} | Win-rate: ${winRate}% | R:R: ${rr.toFixed(2)}`);
        console.log(`Draw-down: ${maxDD.toFixed(2)} USDT | Streak perdedora: ${streak}`);
        console.log('=====================================\n');
        resolve();
      });
  });
}

/* ---------- Bucle principal ---------- */
runScanner();
setInterval(runScanner, config.checkInterval);
setInterval(() => printMetrics(), config.metrics.printEveryMs);