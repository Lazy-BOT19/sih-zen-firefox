import type {
  ExtensionSettings,
  ResolvedCurrencyCode,
  SteamCurrencyMeta,
  WearTierMeta,
} from './types';

export const STEAM_APP_IDS = {
  CS2: 730,
  TF2: 440,
  DOTA2: 570,
  RUST: 252490,
  STEAM: 753,
} as const;

export const SKINPORT_SUPPORTED_APPS = new Set<number>([
  STEAM_APP_IDS.CS2,
  STEAM_APP_IDS.TF2,
  STEAM_APP_IDS.DOTA2,
  STEAM_APP_IDS.RUST,
]);

export const STEAM_CURRENCIES: Record<number, SteamCurrencyMeta> = {
  1: { id: 1, code: 'USD', symbol: '$', decimals: 2, symbolAfter: false },
  2: { id: 2, code: 'GBP', symbol: '£', decimals: 2, symbolAfter: false },
  3: { id: 3, code: 'EUR', symbol: '€', decimals: 2, symbolAfter: true },
  4: { id: 4, code: 'CHF', symbol: 'CHF ', decimals: 2, symbolAfter: false },
  5: { id: 5, code: 'RUB', symbol: 'pуб.', decimals: 2, symbolAfter: true },
  6: { id: 6, code: 'PLN', symbol: 'zł', decimals: 2, symbolAfter: true },
  7: { id: 7, code: 'BRL', symbol: 'R$ ', decimals: 2, symbolAfter: false },
  8: { id: 8, code: 'JPY', symbol: '¥', decimals: 0, symbolAfter: false },
  9: { id: 9, code: 'NOK', symbol: 'kr', decimals: 2, symbolAfter: true },
  11: { id: 11, code: 'SEK', symbol: 'kr', decimals: 2, symbolAfter: true },
  17: { id: 17, code: 'TRY', symbol: 'TL', decimals: 2, symbolAfter: true },
  20: { id: 20, code: 'CAD', symbol: 'CDN$ ', decimals: 2, symbolAfter: false },
  21: { id: 21, code: 'AUD', symbol: 'A$ ', decimals: 2, symbolAfter: false },
  23: { id: 23, code: 'CNY', symbol: '¥', decimals: 2, symbolAfter: false },
  24: { id: 24, code: 'CZK', symbol: 'Kč', decimals: 2, symbolAfter: true },
  28: { id: 28, code: 'DKK', symbol: 'kr', decimals: 2, symbolAfter: true },
};

export const CURRENCY_CODE_TO_STEAM_ID: Record<ResolvedCurrencyCode, number> = {
  USD: 1,
  GBP: 2,
  EUR: 3,
  CHF: 4,
  RUB: 5,
  PLN: 6,
  BRL: 7,
  JPY: 8,
  NOK: 9,
  SEK: 11,
  TRY: 17,
  CAD: 20,
  AUD: 21,
  CNY: 23,
  CZK: 24,
  DKK: 28,
};

export const CS2_WEAR_TIERS: WearTierMeta[] = [
  { code: 'FN', nameKey: 'wearFN', min: 0.0, max: 0.07, color: '#22c55e' },
  { code: 'MW', nameKey: 'wearMW', min: 0.07, max: 0.15, color: '#84cc16' },
  { code: 'FT', nameKey: 'wearFT', min: 0.15, max: 0.38, color: '#facc15' },
  { code: 'WW', nameKey: 'wearWW', min: 0.38, max: 0.45, color: '#fb923c' },
  { code: 'BS', nameKey: 'wearBS', min: 0.45, max: 1.0, color: '#ef4444' },
];

export const DOPPLER_PHASES: Record<number, string> = {
  // Doppler
  415: 'Ruby',
  416: 'Sapphire',
  417: 'Black Pearl',
  418: 'Phase 1',
  419: 'Phase 2',
  420: 'Phase 3',
  421: 'Phase 4',
  // Gamma Doppler
  568: 'Emerald',
  569: 'Phase 1',
  570: 'Phase 2',
  571: 'Phase 3',
  572: 'Phase 4',
  // Butterfly / Huntsman / etc. Doppler
  617: 'Black Pearl',
  618: 'Phase 2',
  619: 'Sapphire',
  852: 'Phase 1',
  853: 'Phase 2',
  854: 'Phase 3',
  855: 'Phase 4',
  // Glock-18 Gamma Doppler
  1119: 'Emerald',
  1120: 'Phase 1',
  1121: 'Phase 2',
  1122: 'Phase 3',
  1123: 'Phase 4',
};

export const DEFAULT_FLOAT_SERVER_URL = 'https://api.csfloat.com';

export const DEFAULT_SETTINGS: ExtensionSettings = {
  language: 'auto',
  currency: 'AUTO',
  priceSource: 'skinport',
  steamFeePercent: 5,
  publisherFeePercent: 10,
  defaultAppId: STEAM_APP_IDS.CS2,
  cacheTtlMinutes: 30,
  rateLimitMs: 1500,
  csfloatApiKey: '',
  floatServerUrl: DEFAULT_FLOAT_SERVER_URL,
  pricempireApiKey: '',
  enableInventory: true,
  enableStacking: true,
  enableQuickSell: true,
  enableMarket: true,
  enableTradeEvaluator: true,
  enableAntiScam: true,
  enableProfileBar: true,
  quickSellMode: 'undercut_cent',
  quickSellOffsetPercent: 0,
  autoLoadPrices: true,
  defaultStackDuplicates: false,
  showStickerValues: true,
  showTradeLocks: true,
  tradeImbalanceWarningPercent: 20,
  warnOnEmptyReceive: true,
  enableTradeNotifications: false,
  tradeCheckIntervalMinutes: 5,
};

export const BRIDGE_CHANNEL = 'SIH_ZEN_BRIDGE' as const;
export const SKINPORT_CACHE_TTL_MS = 15 * 60 * 1000;
export const FLOAT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
