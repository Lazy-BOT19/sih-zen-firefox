import { DEFAULT_SETTINGS, FLOAT_CACHE_TTL_MS, SKINPORT_CACHE_TTL_MS } from './constants';
import type {
  CacheStats,
  ExtensionSettings,
  FloatInspectData,
  ResolvedCurrencyCode,
  SkinportItemEntry,
} from './types';
import { webext } from './webext';

const SETTINGS_KEY = 'sihz_settings';
const STEAM_PRICE_PREFIX = 'sihz_sp:';
const CSFLOAT_PRICE_PREFIX = 'sihz_csf:';
const SKINPORT_PREFIX = 'sihz_skinport:';
const FLOAT_PREFIX = 'sihz_float:';
const FX_RATES_KEY = 'sihz_fx_usd';
const FX_RATES_TTL_MS = 12 * 60 * 60 * 1000;

export interface CachedSteamPrice {
  lowest: number | null;
  median: number | null;
  volume: number | null;
  updatedAt: number;
}

export interface CachedCsfloatPrice {
  lowestUsd: number | null;
  listingId?: string | null;
  updatedAt: number;
}

interface CachedFxRates {
  updatedAt: number;
  rates: Record<string, number>;
}

interface CachedSkinportFeed {
  updatedAt: number;
  items: Record<string, SkinportItemEntry>;
}

const VALID_CURRENCIES = new Set([
  'AUTO',
  'EUR',
  'USD',
  'GBP',
  'CHF',
  'CAD',
  'AUD',
  'PLN',
  'BRL',
  'RUB',
  'TRY',
  'CNY',
  'JPY',
  'NOK',
  'SEK',
  'DKK',
  'CZK',
]);

const VALID_PRICE_SOURCES = new Set(['skinport', 'steam', 'csfloat']);
const VALID_LANGUAGES = new Set(['auto', 'en', 'fr']);
const VALID_QUICK_SELL_MODES = new Set(['undercut_cent', 'exact', 'percent']);

/**
 * Heals any corrupted settings (for example, legacy display labels stored from `<option>` elements).
 */
export function sanitizeSettings(raw: Partial<ExtensionSettings>): {
  settings: ExtensionSettings;
  changed: boolean;
} {
  const settings: ExtensionSettings = { ...DEFAULT_SETTINGS, ...raw };
  let changed = false;

  // Currency
  if (typeof settings.currency !== 'string' || !VALID_CURRENCIES.has(settings.currency)) {
    const rawCur = String(settings.currency ?? '');
    const codeMatch = rawCur.match(/^([A-Z]{3})\b/);
    if (codeMatch && VALID_CURRENCIES.has(codeMatch[1])) {
      settings.currency = codeMatch[1] as ExtensionSettings['currency'];
    } else if (/auto|portefeuille|wallet/i.test(rawCur)) {
      settings.currency = 'AUTO';
    } else {
      settings.currency = DEFAULT_SETTINGS.currency;
    }
    changed = true;
  }

  // Price source
  if (typeof settings.priceSource !== 'string' || !VALID_PRICE_SOURCES.has(settings.priceSource)) {
    const rawSrc = String(settings.priceSource ?? '');
    if (/csfloat/i.test(rawSrc)) {
      settings.priceSource = 'csfloat';
    } else if (/skinport/i.test(rawSrc)) {
      settings.priceSource = 'skinport';
    } else if (/steam|marché|marche/i.test(rawSrc)) {
      settings.priceSource = 'steam';
    } else {
      settings.priceSource = DEFAULT_SETTINGS.priceSource;
    }
    changed = true;
  }

  // Language
  if (typeof settings.language !== 'string' || !VALID_LANGUAGES.has(settings.language)) {
    const rawLang = String(settings.language ?? '');
    if (/fr/i.test(rawLang)) {
      settings.language = 'fr';
    } else if (/en/i.test(rawLang)) {
      settings.language = 'en';
    } else {
      settings.language = DEFAULT_SETTINGS.language;
    }
    changed = true;
  }

  // Quick-sell mode
  if (
    typeof settings.quickSellMode !== 'string' ||
    !VALID_QUICK_SELL_MODES.has(settings.quickSellMode)
  ) {
    const rawMode = String(settings.quickSellMode ?? '');
    if (/percent|pourcentage/i.test(rawMode)) {
      settings.quickSellMode = 'percent';
    } else if (/exact/i.test(rawMode)) {
      settings.quickSellMode = 'exact';
    } else {
      settings.quickSellMode = DEFAULT_SETTINGS.quickSellMode;
    }
    changed = true;
  }

  // Default AppID
  if (typeof settings.defaultAppId !== 'number' || !Number.isFinite(settings.defaultAppId)) {
    const rawApp = String(settings.defaultAppId ?? '');
    const parenDigits = rawApp.match(/\((\d+)\)/) ?? rawApp.match(/(\d{2,})/);
    settings.defaultAppId = parenDigits
      ? Number.parseInt(parenDigits[1], 10)
      : DEFAULT_SETTINGS.defaultAppId;
    changed = true;
  }

  return { settings, changed };
}

export async function getSettings(): Promise<ExtensionSettings> {
  const raw = await webext.storage.local.get(SETTINGS_KEY);
  const stored = (raw[SETTINGS_KEY] ?? {}) as Partial<ExtensionSettings>;
  const { settings, changed } = sanitizeSettings(stored);
  if (changed && Object.keys(stored).length > 0) {
    await webext.storage.local.set({ [SETTINGS_KEY]: settings });
  }
  return settings;
}

export async function saveSettings(
  patch: Partial<ExtensionSettings>,
): Promise<ExtensionSettings> {
  const current = await getSettings();
  const { settings: next } = sanitizeSettings({ ...current, ...patch });
  await webext.storage.local.set({ [SETTINGS_KEY]: next });
  return next;
}

export async function resetSettings(): Promise<ExtensionSettings> {
  await webext.storage.local.set({ [SETTINGS_KEY]: { ...DEFAULT_SETTINGS } });
  return { ...DEFAULT_SETTINGS };
}

export function onSettingsChanged(
  callback: (settings: ExtensionSettings) => void,
): void {
  webext.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local' || !changes[SETTINGS_KEY]) return;
    const stored = (changes[SETTINGS_KEY].newValue ?? {}) as Partial<ExtensionSettings>;
    const { settings } = sanitizeSettings(stored);
    callback(settings);
  });
}

function makeSteamKey(appId: number, currency: ResolvedCurrencyCode, marketHashName: string): string {
  return `${STEAM_PRICE_PREFIX}${appId}:${currency}:${marketHashName}`;
}

export async function getCachedSteamPrices(
  appId: number,
  currency: ResolvedCurrencyCode,
  names: string[],
  ttlMs: number,
): Promise<Map<string, CachedSteamPrice>> {
  const result = new Map<string, CachedSteamPrice>();
  if (names.length === 0) return result;

  const keys = names.map((n) => makeSteamKey(appId, currency, n));
  const raw = await webext.storage.local.get(keys);
  const now = Date.now();

  for (let i = 0; i < names.length; i++) {
    const entry = raw[keys[i]] as CachedSteamPrice | undefined;
    if (entry && now - entry.updatedAt <= ttlMs) {
      result.set(names[i], entry);
    }
  }
  return result;
}

export async function setCachedSteamPrice(
  appId: number,
  currency: ResolvedCurrencyCode,
  marketHashName: string,
  entry: CachedSteamPrice,
): Promise<void> {
  await webext.storage.local.set({
    [makeSteamKey(appId, currency, marketHashName)]: entry,
  });
}

function makeCsfloatKey(marketHashName: string): string {
  return `${CSFLOAT_PRICE_PREFIX}${marketHashName}`;
}

export async function getCachedCsfloatPrices(
  names: string[],
  ttlMs: number,
): Promise<Map<string, CachedCsfloatPrice>> {
  const result = new Map<string, CachedCsfloatPrice>();
  if (names.length === 0) return result;

  const keys = names.map((n) => makeCsfloatKey(n));
  const raw = await webext.storage.local.get(keys);
  const now = Date.now();

  for (let i = 0; i < names.length; i++) {
    const entry = raw[keys[i]] as CachedCsfloatPrice | undefined;
    if (entry && now - entry.updatedAt <= ttlMs) {
      result.set(names[i], entry);
    }
  }
  return result;
}

export async function setCachedCsfloatPrice(
  marketHashName: string,
  entry: CachedCsfloatPrice,
): Promise<void> {
  await webext.storage.local.set({
    [makeCsfloatKey(marketHashName)]: entry,
  });
}

export async function getCachedFxRates(ignoreTtl = false): Promise<Record<string, number> | null> {
  const raw = await webext.storage.local.get(FX_RATES_KEY);
  const cached = raw[FX_RATES_KEY] as CachedFxRates | undefined;
  if (!cached || !cached.rates) return null;
  if (!ignoreTtl && Date.now() - cached.updatedAt > FX_RATES_TTL_MS) {
    return null;
  }
  return cached.rates;
}

export async function setCachedFxRates(rates: Record<string, number>): Promise<void> {
  const entry: CachedFxRates = {
    updatedAt: Date.now(),
    rates,
  };
  await webext.storage.local.set({ [FX_RATES_KEY]: entry });
}

function makeSkinportKey(appId: number, currency: ResolvedCurrencyCode): string {
  return `${SKINPORT_PREFIX}${appId}:${currency}`;
}

export async function getSkinportCache(
  appId: number,
  currency: ResolvedCurrencyCode,
  ignoreTtl = false,
): Promise<Record<string, SkinportItemEntry> | null> {
  const key = makeSkinportKey(appId, currency);
  const raw = await webext.storage.local.get(key);
  const feed = raw[key] as CachedSkinportFeed | undefined;
  if (!feed) return null;
  if (!ignoreTtl && Date.now() - feed.updatedAt > SKINPORT_CACHE_TTL_MS) {
    return null;
  }
  return feed.items;
}

export async function setSkinportCache(
  appId: number,
  currency: ResolvedCurrencyCode,
  items: Record<string, SkinportItemEntry>,
): Promise<void> {
  const feed: CachedSkinportFeed = {
    updatedAt: Date.now(),
    items,
  };
  await webext.storage.local.set({
    [makeSkinportKey(appId, currency)]: feed,
  });
}

export async function getCachedFloat(inspectLink: string): Promise<FloatInspectData | null> {
  const key = `${FLOAT_PREFIX}${inspectLink}`;
  const raw = await webext.storage.local.get(key);
  const entry = raw[key] as FloatInspectData | undefined;
  if (!entry) return null;
  if (Date.now() - entry.fetchedAt > FLOAT_CACHE_TTL_MS) {
    return null;
  }
  return entry;
}

export async function setCachedFloat(data: FloatInspectData): Promise<void> {
  await webext.storage.local.set({
    [`${FLOAT_PREFIX}${data.inspectLink}`]: data,
  });
}

export async function getCacheStats(): Promise<CacheStats> {
  const all = await webext.storage.local.get(null);
  let steamEntries = 0;
  let csfloatEntries = 0;
  let floatEntries = 0;
  const skinportApps: string[] = [];
  let approxBytes = 0;

  for (const [k, v] of Object.entries(all)) {
    if (k === SETTINGS_KEY) continue;
    approxBytes += k.length + JSON.stringify(v).length;
    if (k.startsWith(STEAM_PRICE_PREFIX)) steamEntries += 1;
    else if (k.startsWith(CSFLOAT_PRICE_PREFIX)) csfloatEntries += 1;
    else if (k.startsWith(FLOAT_PREFIX)) floatEntries += 1;
    else if (k.startsWith(SKINPORT_PREFIX)) skinportApps.push(k.replace(SKINPORT_PREFIX, ''));
  }

  return { steamEntries, csfloatEntries, skinportApps, floatEntries, approxBytes };
}

export async function clearAllCaches(): Promise<void> {
  const all = await webext.storage.local.get(null);
  const keysToRemove = Object.keys(all).filter(
    (k) =>
      k.startsWith(STEAM_PRICE_PREFIX) ||
      k.startsWith(CSFLOAT_PRICE_PREFIX) ||
      k.startsWith(SKINPORT_PREFIX) ||
      k.startsWith(FLOAT_PREFIX) ||
      k === FX_RATES_KEY,
  );
  if (keysToRemove.length > 0) {
    await webext.storage.local.remove(keysToRemove);
  }
}
