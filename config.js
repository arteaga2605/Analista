// config.js
/*
 * ICHIMOKU-15M + VALIDADOR + METRICAS + ML + TELEGRAM
 */
const config = {
  symbols: [
    'BTCUSDT', 'ETHUSDT', 'LINKUSDT', 'SOLUSDT', 'AVAXUSDT',
    'MATICUSDT', 'ADAUSDT', 'DOTUSDT'
  ],
  interval: '15m',

  tenkanPeriod: 9,
  kijunPeriod: 26,
  senkouBPeriod: 52,
  chikouLag: 26,

  atrPeriod: 14,
  slMultiplier: 1.2,
  tpMultiplier: 1.8,

  rsiPeriod: 14,
  rsiOverbought: 70,
  rsiOversold: 30,

  weakness: {
    enabled: true,
    minRsiDiff: 5,
    minPinBarPct: 0.3,
    lookBackVelas: 3
  },

  limit: 500,
  checkInterval: 15 * 60 * 1000,

  // Validador de datos
  validator: {
    maxGapPct: 1.0,           // gap > 1 % → descartar
    minQuoteVolume: 30000000  // 30 M USDT
  },

  // ML
  ml: {
    logTrades: true,
    csvFile: 'trades.csv',
    minProb: 0.55             // umbral para disparar señal (se usará después)
  },

  // Métricas
  metrics: {
    printEveryMs: 60 * 60 * 1000, // cada hora
    csvFile: 'trades.csv'
  },

  // Telegram
  telegram: {
    sendChart: true,          // imagen quickchart
    sendVoice: true,          // mp3 en debilidad
    voiceFile: 'alert.mp3'    // debe existir en raíz
  }
};

module.exports = config;