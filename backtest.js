// backtest.js
const axios = require('axios');
const { ATR } = require('technicalindicators');
const config = require('./config');

async function fetchHistorical(symbol, limit = 2000) {
  const url = 'https://api.binance.com/api/v3/klines';
  try {
    const { data } = await axios.get(url, { params: { symbol, interval: config.interval, limit } });
    return data.map(k => ({
      openTime: k[0],
      open: parseFloat(k[1]),
      high: parseFloat(k[2]),
      low: parseFloat(k[3]),
      close: parseFloat(k[4]),
      closeTime: k[6]
    }));
  } catch (e) {
    console.error(`[${symbol}] fetchHistorical -> ${e.message}`);
    return [];
  }
}

// Ichimoku + ATR (misma lógica que analysis.js)
function calcIchimokoATR(klines) {
  const h = klines.map(k => k.high), l = klines.map(k => k.low), c = klines.map(k => k.close);
  const atr = ATR.calculate({ high: h, low: l, close: c, period: config.atrPeriod });
  const ten = [], kij = [], senA = [], senB = [], chk = [];
  for (let i = 0; i < klines.length; i++) {
    const hh9 = Math.max(...h.slice(Math.max(i - 8, 0), i + 1)), ll9 = Math.min(...l.slice(Math.max(i - 8, 0), i + 1));
    ten.push((hh9 + ll9) / 2);
    const hh26 = Math.max(...h.slice(Math.max(i - 25, 0), i + 1)), ll26 = Math.min(...l.slice(Math.max(i - 25, 0), i + 1));
    kij.push((hh26 + ll26) / 2);
    const hh52 = Math.max(...h.slice(Math.max(i - 51, 0), i + 1)), ll52 = Math.min(...l.slice(Math.max(i - 51, 0), i + 1));
    senB.push((hh52 + ll52) / 2);
    senA.push((ten[i] + kij[i]) / 2);
    const lag = i - 26; chk.push(lag >= 0 ? c[lag] : NaN);
  }
  const out = []; const st = config.senkouBPeriod - 1;
  for (let i = st; i < klines.length; i++) {
    const fa = senA[i], fb = senB[i], futA = i + 26 < klines.length ? senA[i + 26] : NaN, futB = i + 26 < klines.length ? senB[i + 26] : NaN;
    out.push({ ...klines[i], tenkan: ten[i], kijun: kij[i], futureA: futA, futureB: futB, chikou: chk[i], atr: atr[i - st] });
  }
  return out;
}

function simulate(data) {
  let pos = 'NONE', entry = 0, sl = 0, tp = 0, wins = 0, losses = 0;
  for (let i = 1; i < data.length; i++) {
    const curr = data[i], prev = data[i - 1];
    if (!curr.atr || !curr.futureA) continue;

    // cerrar posiciones
    if (pos === 'LONG') {
      if (curr.low <= sl) { losses++; pos = 'NONE'; }
      else if (curr.high >= tp) { wins++; pos = 'NONE'; }
    } else if (pos === 'SHORT') {
      if (curr.high >= sl) { losses++; pos = 'NONE'; }
      else if (curr.low <= tp) { wins++; pos = 'NONE'; }
    }

    // abrir
    if (pos === 'NONE') {
      const above = curr.close > curr.futureA && curr.close > curr.futureB;
      const below = curr.close < curr.futureA && curr.close < curr.futureB;
      const chAbove = curr.chikou > curr.close, chBelow = curr.chikou < curr.close;
      const crossUp = curr.tenkan > curr.kijun && prev.tenkan <= prev.kijun;
      const crossDown = curr.tenkan < curr.kijun && prev.tenkan >= prev.kijun;
      const atrVal = curr.atr;

      if (above && chAbove && crossUp) {
        pos = 'LONG'; entry = curr.close;
        sl = entry - atrVal * config.slMultiplier;
        tp = entry + atrVal * config.tpMultiplier;
      } else if (below && chBelow && crossDown) {
        pos = 'SHORT'; entry = curr.close;
        sl = entry + atrVal * config.slMultiplier;
        tp = entry - atrVal * config.tpMultiplier;
      }
    }
  }
  const total = wins + losses;
  const wr = total ? (wins / total * 100).toFixed(2) : '0.00';
  console.log(`------ Backtest ${process.argv[2]} ------`);
  console.log(`Velas: ${data.length}  (${config.interval})`);
  console.log(`Operaciones: ${total}`);
  console.log(`Ganadas: ${wins}  |  Perdidas: ${losses}`);
  console.log(`Win-rate: ${wr} %`);
  console.log(`R:R promedio 1:1.5 (SL ${config.slMultiplier}×ATR | TP ${config.tpMultiplier}×ATR)`);
}

async function main() {
  const symbol = process.argv[2];
  if (!symbol) { console.log('Uso: node backtest.js BTCUSDT'); return; }
  const klines = await fetchHistorical(symbol.toUpperCase(), 2000);
  const data = calcIchimokoATR(klines);
  simulate(data);
}

main();