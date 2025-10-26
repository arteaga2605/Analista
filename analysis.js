// analysis.js
const axios = require('axios');
const axiosRetry = require('axios-retry');
const { ATR, RSI } = require('technicalindicators');
const config = require('./config');
const fs = require('fs');

// Aplicamos retry a axios ‑- versión moderna
axiosRetry.default(axios, {
  retries: 3,
  retryDelay: (retryCount) => retryCount * 1000   // 1 s, 2 s, 3 s
});

// Axios con timeout
const httpClient = axios.create({ timeout: 8000 });

/* ---------- 1. Descarga con validador ---------- */
async function fetchKlines(symbol) {
  const url = 'https://api.binance.com/api/v3/klines';
  try {
    const { data } = await httpClient.get(url, {
      params: { symbol, interval: config.interval, limit: config.limit }
    });
    const parsed = data.map(k => ({
      openTime: k[0],
      open: parseFloat(k[1]),
      high: parseFloat(k[2]),
      low: parseFloat(k[3]),
      close: parseFloat(k[4]),
      volume: parseFloat(k[5]),
      quoteAssetVolume: parseFloat(k[7]),
      closeTime: k[6]
    }));

    // Validador
    const last = parsed[parsed.length - 1];
    const gap = (last.high - last.low) / last.close * 100;
    if (gap > config.validator.maxGapPct) {
      console.log(`[${symbol}] Gap ${gap.toFixed(2)}% > umbral. Descartado.`);
      return [];
    }
    if (last.quoteAssetVolume < config.validator.minQuoteVolume) {
      console.log(`[${symbol}] Volumen ${last.quoteAssetVolume} < umbral. Descartado.`);
      return [];
    }
    return parsed;
  } catch (e) {
    console.error(`[${symbol}] fetchKlines -> ${e.message}`);
    return [];
  }
}

/* ---------- 2. Ichimoku + ATR + RSI ---------- */
function calculateIchimoku(klines) {
  const h = klines.map(k => k.high);
  const l = klines.map(k => k.low);
  const c = klines.map(k => k.close);

  const atrVals = ATR.calculate({ high: h, low: l, close: c, period: config.atrPeriod });
  const rsiVals = RSI.calculate({ values: c, period: config.rsiPeriod });

  const ten = [], kij = [], senA = [], senB = [], chk = [];
  for (let i = 0; i < klines.length; i++) {
    const hh9 = Math.max(...h.slice(Math.max(i - 8, 0), i + 1));
    const ll9 = Math.min(...l.slice(Math.max(i - 8, 0), i + 1));
    ten.push((hh9 + ll9) / 2);

    const hh26 = Math.max(...h.slice(Math.max(i - 25, 0), i + 1));
    const ll26 = Math.min(...l.slice(Math.max(i - 25, 0), i + 1));
    kij.push((hh26 + ll26) / 2);

    const hh52 = Math.max(...h.slice(Math.max(i - 51, 0), i + 1));
    const ll52 = Math.min(...l.slice(Math.max(i - 51, 0), i + 1));
    senB.push((hh52 + ll52) / 2);
    senA.push((ten[i] + kij[i]) / 2);

    const lag = i - config.chikouLag;
    chk.push(lag >= 0 ? c[lag] : NaN);
  }

  const out = [];
  const st = config.senkouBPeriod - 1;
  for (let i = st; i < klines.length; i++) {
    const fa = senA[i], fb = senB[i];
    const futureA = i + 26 < klines.length ? senA[i + 26] : NaN;
    const futureB = i + 26 < klines.length ? senB[i + 26] : NaN;
    out.push({
      ...klines[i],
      tenkan: ten[i],
      kijun: kij[i],
      futureA, futureB,
      chikou: chk[i],
      atr: atrVals[i - st],
      rsi: rsiVals[i - st]
    });
  }
  return out;
}

/* ---------- 3. Debilidad ---------- */
function weaknessBeforeTP(data, entryPrice, tpPrice, isLong) {
  if (!config.weakness.enabled) return false;
  const look = config.weakness.lookBackVelas;
  const start = Math.max(data.length - look - 1, 0);
  let rsiPrev = data[start].rsi;
  let found = false;

  for (let i = start + 1; i < data.length; i++) {
    const d = data[i];
    const body = Math.abs(d.close - d.open);
    const mechaSup = d.high - Math.max(d.open, d.close);
    const mechaInf = Math.min(d.open, d.close) - d.low;
    const pinLong = mechaSup >= body * config.weakness.minPinBarPct / 100;
    const pinShort = mechaInf >= body * config.weakness.minPinBarPct / 100;

    const rsiGiraLong = isLong && (rsiPrev - d.rsi) >= config.weakness.minRsiDiff;
    const rsiGiraShort = !isLong && (d.rsi - rsiPrev) >= config.weakness.minRsiDiff;

    if ((isLong && pinLong && rsiGiraLong) || (!isLong && pinShort && rsiGiraShort)) found = true;
    rsiPrev = d.rsi;
  }
  return found;
}

/* ---------- 4. Feature vector para ML ---------- */
function buildFeatureVector(data, entry, isLong) {
  const last = data[data.length - 2];
  const cloudThick = Math.abs(last.futureA - last.futureB);
  const hour = new Date(last.closeTime).getUTCHours();
  return [
    (last.tenkan - last.kijun) / last.close, // gap tenkan-kijun
    last.atr / last.close,                   // atr %
    last.rsi / 100,                          // rsi normalizado
    cloudThick / last.close,                 // nube grosor
    hour / 24                                // hora del día
  ];
}

/* ---------- 5. Log trade + ML guardado ---------- */
function logTrade(symbol, signal, entry, sl, tp, isLong, featureVector) {
  if (!config.ml.logTrades) return;
  const fv = featureVector.join(',');
  const row = `${new Date().toISOString()},${symbol},${signal},${entry},${sl},${tp},${isLong ? 'LONG' : 'SHORT'},${fv},PENDIENTE\n`;
  fs.appendFileSync(config.ml.csvFile, row);
}

/* ---------- 6. Señal principal ---------- */
function checkSignals(data) {
  if (data.length < 3) return { signal: 'HOLD', price: 0, sl: 0, tp: 0 };

  const curr = data[data.length - 2];
  const prev = data[data.length - 3];
  if (!curr.atr || !curr.futureA) return { signal: 'HOLD', price: 0, sl: 0, tp: 0 };

  const price = curr.close;
  const atr = curr.atr;
  const above = price > curr.futureA && price > curr.futureB;
  const below = price < curr.futureA && price < curr.futureB;
  const chAbove = curr.chikou > price;
  const chBelow = curr.chikou < price;
  const crossUp = curr.tenkan > curr.kijun && prev.tenkan <= prev.kijun;
  const crossDown = curr.tenkan < curr.kijun && prev.tenkan >= prev.kijun;

  // LONG
  if (above && chAbove && crossUp) {
    const sl = price - atr * config.slMultiplier;
    const tp = price + atr * config.tpMultiplier;
    const debil = weaknessBeforeTP(data, price, tp, true);
    const fv = buildFeatureVector(data, price, true);
    logTrade('UNKNOWN', 'LONG', price, sl, tp, true, fv);
    return {
      signal: 'LONG 🟢',
      price: price.toFixed(4),
      sl: sl.toFixed(4),
      tp: tp.toFixed(4),
      weakness: debil ? '⚠️ Debilidad → considera cerrar 50 %' : '',
      featureVector: fv
    };
  }
  // SHORT
  if (below && chBelow && crossDown) {
    const sl = price + atr * config.slMultiplier;
    const tp = price - atr * config.tpMultiplier;
    const debil = weaknessBeforeTP(data, price, tp, false);
    const fv = buildFeatureVector(data, price, false);
    logTrade('UNKNOWN', 'SHORT', price, sl, tp, false, fv);
    return {
      signal: 'SHORT 🔴',
      price: price.toFixed(4),
      sl: sl.toFixed(4),
      tp: tp.toFixed(4),
      weakness: debil ? '⚠️ Debilidad → considera cerrar 50 %' : '',
      featureVector: fv
    };
  }
  return { signal: 'HOLD ⚪️', price: price.toFixed(4), sl: 0, tp: 0, weakness: '' };
}

module.exports = { fetchKlines, calculateIchimoku, checkSignals };