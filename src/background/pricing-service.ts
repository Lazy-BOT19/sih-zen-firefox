import { CURRENCY_CODE_TO_STEAM_ID, SKINPORT_SUPPORTED_APPS } from '../shared/constants';
import { parseSteamPrice } from '../shared/currency';
import {
  getCachedCsfloatPrices,
  getCachedFxRates,
  getCachedSteamPrices,
  getSettings,
  getSkinportCache,
  setCachedCsfloatPrice,
  setCachedFxRates,
  setCachedSteamPrice,
  setSkinportCache,
  type CachedCsfloatPrice,
  type CachedSteamPrice,
} from '../shared/storage';
import type {
  ItemPriceData,
  PriceQueryItem,
  PriceSource,
  ResolvedCurrencyCode,
  SkinportItemEntry,
} from '../shared/types';
import { HttpStatusError, RateLimitedQueue } from './rate-limiter';

// Dedicated per-platform rate limiters tuned for Steam, CSFloat, and Skinport limits.
const steamQueue = new RateLimitedQueue({
  minIntervalMs: 1500,
  maxRequestsPerWindow: 18,
  windowMs: 60_000,
  maxRetries: 2,
  baseBackoffMs: 5000,
  maxBackoffMs: 60_000,
});

const csfloatQueue = new RateLimitedQueue({
  minIntervalMs: 500,
  maxRequestsPerWindow: 50,
  windowMs: 60_000,
  maxRetries: 2,
  baseBackoffMs: 3000,
  maxBackoffMs: 60_000,
});

const skinportQueue = new RateLimitedQueue({
  minIntervalMs: 1000,
  maxRequestsPerWindow: 7,
  windowMs: 5 * 60_000,
  maxRetries: 0,
  baseBackoffMs: 30_000,
  maxBackoffMs: 60_000,
});

const skinportInFlight = new Map<string, Promise<Record<string, SkinportItemEntry>>>();
let fxInFlight: Promise<Record<string, number>> | null = null;

// In-memory TTL cache for CSGOTrader CloudFront bulk CS2 price feeds (avoids storage quota issues).
const CDN_TTL_MS = 30 * 60 * 1000;
type CdnFeedKind = 'skinport' | 'steam' | 'csfloat';
type CdnParsedEntry = { min: number | null; suggested: number | null };
const cdnCache = new Map<CdnFeedKind, { updatedAt: number; data: Record<string, CdnParsedEntry> }>();
const cdnInFlight = new Map<CdnFeedKind, Promise<Record<string, CdnParsedEntry>>>();

// Built-in fallback rates (USD -> currency) used only if FX endpoint is unreachable.
const FALLBACK_USD_RATES: Record<ResolvedCurrencyCode, number> = {
  USD: 1,
  EUR: 0.92,
  GBP: 0.79,
  CHF: 0.88,
  CAD: 1.38,
  AUD: 1.52,
  PLN: 3.98,
  BRL: 5.75,
  RUB: 92,
  TRY: 34,
  CNY: 7.2,
  JPY: 152,
  NOK: 10.8,
  SEK: 10.5,
  DKK: 6.86,
  CZK: 23.2,
};

interface SkinportApiRow {
  market_hash_name: string;
  suggested_price: number | null;
  min_price: number | null;
  median_price: number | null;
  quantity: number;
  item_page?: string;
  market_page?: string;
}

interface CsfloatListingRow {
  id?: string | number;
  price?: number;
}

function asPositiveNumber(val: unknown): number | null {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0 ? val : null;
}

function roundMoney(val: number): number {
  return Math.round(val * 100) / 100;
}

export function parseCdnSkinportEntry(raw: unknown): CdnParsedEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as { starting_at?: unknown; suggested_price?: unknown };
  const min = asPositiveNumber(row.starting_at);
  const suggested = asPositiveNumber(row.suggested_price);
  if (min === null && suggested === null) return null;
  return { min, suggested };
}

export function parseCdnSteamEntry(raw: unknown): CdnParsedEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as {
    last_24h?: unknown;
    last_7d?: unknown;
    last_30d?: unknown;
    last_90d?: unknown;
  };
  const price =
    asPositiveNumber(row.last_24h) ??
    asPositiveNumber(row.last_7d) ??
    asPositiveNumber(row.last_30d) ??
    asPositiveNumber(row.last_90d);
  if (price === null) return null;
  return { min: price, suggested: asPositiveNumber(row.last_7d) ?? price };
}

export function parseCdnCsfloatEntry(raw: unknown): CdnParsedEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as {
    price?: unknown;
    starting_at?: { price?: unknown } | null;
  };
  const price =
    asPositiveNumber(row.starting_at?.price) ?? asPositiveNumber(row.price);
  if (price === null) return null;
  return { min: price, suggested: price };
}

async function fetchCdnFeed(kind: CdnFeedKind): Promise<Record<string, CdnParsedEntry>> {
  const cached = cdnCache.get(kind);
  if (cached && Date.now() - cached.updatedAt <= CDN_TTL_MS) {
    return cached.data;
  }

  const existing = cdnInFlight.get(kind);
  if (existing) return existing;

  const parser =
    kind === 'skinport'
      ? parseCdnSkinportEntry
      : kind === 'steam'
        ? parseCdnSteamEntry
        : parseCdnCsfloatEntry;

  const task = (async (): Promise<Record<string, CdnParsedEntry>> => {
    try {
      const res = await fetch(`https://prices.csgotrader.app/latest/${kind}.json`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) {
        throw new HttpStatusError(res.status, `CDN ${kind} HTTP ${res.status}`);
      }
      const raw = (await res.json()) as Record<string, unknown>;
      const parsed: Record<string, CdnParsedEntry> = {};
      for (const [name, entry] of Object.entries(raw)) {
        const p = parser(entry);
        if (p) parsed[name] = p;
      }
      cdnCache.set(kind, { updatedAt: Date.now(), data: parsed });
      return parsed;
    } catch (err) {
      console.warn(`[SIH Zen] CDN ${kind} feed failed:`, err);
      return cached?.data ?? {};
    } finally {
      cdnInFlight.delete(kind);
    }
  })();

  cdnInFlight.set(kind, task);
  return task;
}

function parseRetryAfter(header: string | null): number | null {
  if (!header) return null;
  const seconds = Number.parseInt(header, 10);
  if (Number.isFinite(seconds) && seconds > 0) {
    return seconds * 1000;
  }
  const asDate = Date.parse(header);
  if (Number.isFinite(asDate) && asDate > Date.now()) {
    return asDate - Date.now();
  }
  return null;
}

function parseIntHeader(header: string | null): number | null {
  if (!header) return null;
  const val = Number.parseInt(header, 10);
  return Number.isFinite(val) ? val : null;
}

/**
 * Extracts the lowest CSFloat listing price (USD) and listing ID from either
 * the documented `{ data: [...] }` object or a root array fallback.
 */
export function parseCsfloatListingsResponse(
  payload: unknown,
): { lowestUsd: number | null; listingId: string | null } {
  const rows: CsfloatListingRow[] = Array.isArray(payload)
    ? (payload as CsfloatListingRow[])
    : payload && typeof payload === 'object' && Array.isArray((payload as { data?: unknown }).data)
      ? ((payload as { data: CsfloatListingRow[] }).data)
      : [];

  if (rows.length === 0) {
    return { lowestUsd: null, listingId: null };
  }
  const first = rows[0];
  const lowestUsd = typeof first?.price === 'number' && Number.isFinite(first.price)
    ? first.price / 100
    : null;
  const listingId =
    first?.id !== undefined && first?.id !== null ? String(first.id) : null;
  return { lowestUsd, listingId };
}

export async function getUsdToCurrencyRate(currency: ResolvedCurrencyCode): Promise<number> {
  if (currency === 'USD') return 1;

  const cached = await getCachedFxRates();
  if (cached && typeof cached[currency] === 'number') {
    return cached[currency];
  }

  if (!fxInFlight) {
    fxInFlight = (async (): Promise<Record<string, number>> => {
      try {
        const res = await fetch('https://api.frankfurter.app/latest?from=USD', {
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) throw new HttpStatusError(res.status, `FX HTTP ${res.status}`);
        const json = (await res.json()) as { rates?: Record<string, number> };
        if (json?.rates && typeof json.rates === 'object') {
          await setCachedFxRates(json.rates).catch(() => undefined);
          return json.rates;
        }
      } catch (err) {
        console.warn('[SIH Zen] FX lookup failed, using cached/fallback rates:', err);
      } finally {
        fxInFlight = null;
      }
      return (await getCachedFxRates(true)) ?? FALLBACK_USD_RATES;
    })();
  }

  const rates = await fxInFlight;
  const rate = rates[currency];
  return typeof rate === 'number' && Number.isFinite(rate) && rate > 0
    ? rate
    : FALLBACK_USD_RATES[currency];
}

async function buildSkinportFromCdn(currency: ResolvedCurrencyCode): Promise<Record<string, SkinportItemEntry>> {
  const [cdn, usdRate] = await Promise.all([
    fetchCdnFeed('skinport'),
    getUsdToCurrencyRate(currency),
  ]);
  const map: Record<string, SkinportItemEntry> = {};
  for (const [name, entry] of Object.entries(cdn)) {
    map[name] = {
      min: entry.min !== null ? roundMoney(entry.min * usdRate) : null,
      suggested: entry.suggested !== null ? roundMoney(entry.suggested * usdRate) : null,
      median: null,
      quantity: 0,
    };
  }
  return map;
}

export async function getSkinportBulkMap(
  appId: number,
  currency: ResolvedCurrencyCode,
  forceRefresh = false,
): Promise<Record<string, SkinportItemEntry>> {
  if (!SKINPORT_SUPPORTED_APPS.has(appId)) {
    return {};
  }

  if (!forceRefresh) {
    const cached = await getSkinportCache(appId, currency);
    if (cached && Object.keys(cached).length > 0) return cached;
  }

  const inflightKey = `${appId}:${currency}`;
  const existing = skinportInFlight.get(inflightKey);
  if (existing) return existing;

  const task = (async (): Promise<Record<string, SkinportItemEntry>> => {
    try {
      // Skip hitting api.skinport.com while in 429 cooldown and serve CDN feed immediately.
      if (skinportQueue.getCooldownRemainingMs() > 0 && appId === 730) {
        return await buildSkinportFromCdn(currency);
      }

      const map = await skinportQueue.enqueue(`skinport:${inflightKey}`, async () => {
        const url = `https://api.skinport.com/v1/items?app_id=${appId}&currency=${currency}`;
        const res = await fetch(url, {
          method: 'GET',
          headers: { Accept: 'application/json' },
        });
        if (res.status === 429) {
          throw new HttpStatusError(
            429,
            'Skinport 429 rate limit',
            parseRetryAfter(res.headers.get('retry-after')),
          );
        }
        if (!res.ok) {
          throw new HttpStatusError(res.status, `Skinport HTTP ${res.status}`);
        }
        const rows = (await res.json()) as SkinportApiRow[];
        const built: Record<string, SkinportItemEntry> = {};
        for (const row of rows) {
          if (!row.market_hash_name) continue;
          built[row.market_hash_name] = {
            min: typeof row.min_price === 'number' ? row.min_price : null,
            suggested: typeof row.suggested_price === 'number' ? row.suggested_price : null,
            median: typeof row.median_price === 'number' ? row.median_price : null,
            quantity: typeof row.quantity === 'number' ? row.quantity : 0,
            itemPage: row.item_page,
            marketPage: row.market_page,
          };
        }
        await setSkinportCache(appId, currency, built).catch(() => undefined);
        return built;
      });
      if (Object.keys(map).length > 0) return map;
    } catch (err) {
      console.warn('[SIH Zen] Skinport API unavailable, falling back to CDN/cache:', err);
    } finally {
      skinportInFlight.delete(inflightKey);
    }

    const stale = await getSkinportCache(appId, currency, true);
    if (stale && Object.keys(stale).length > 0) return stale;
    if (appId === 730) return buildSkinportFromCdn(currency);
    return {};
  })();

  skinportInFlight.set(inflightKey, task);
  return task;
}

interface SteamPriceOverviewResponse {
  success: boolean;
  lowest_price?: string;
  median_price?: string;
  volume?: string;
}

async function fetchSteamPriceOverview(
  appId: number,
  currency: ResolvedCurrencyCode,
  marketHashName: string,
  minIntervalMs: number,
): Promise<CachedSteamPrice | null> {
  steamQueue.setMinInterval(Math.max(1200, minIntervalMs));
  const currencyId = CURRENCY_CODE_TO_STEAM_ID[currency] ?? 3;
  const key = `steam:${appId}:${currency}:${marketHashName}`;

  try {
    return await steamQueue.enqueue(key, async () => {
      const url = `https://steamcommunity.com/market/priceoverview/?appid=${appId}&currency=${currencyId}&market_hash_name=${encodeURIComponent(
        marketHashName,
      )}`;
      const res = await fetch(url, { credentials: 'include' });
      if (res.status === 429) {
        throw new HttpStatusError(
          429,
          'Steam 429 rate limit',
          parseRetryAfter(res.headers.get('retry-after')),
        );
      }
      if (!res.ok) {
        return null;
      }
      const data = (await res.json()) as SteamPriceOverviewResponse;
      if (!data.success) return null;

      const parsedVol = data.volume
        ? Number.parseInt(data.volume.replace(/[^0-9]/g, ''), 10)
        : null;
      const entry: CachedSteamPrice = {
        lowest: parseSteamPrice(data.lowest_price),
        median: parseSteamPrice(data.median_price),
        volume: Number.isFinite(parsedVol) ? parsedVol : null,
        updatedAt: Date.now(),
      };
      await setCachedSteamPrice(appId, currency, marketHashName, entry).catch(() => undefined);
      return entry;
    });
  } catch (err) {
    console.warn(`[SIH Zen] Steam priceoverview failed for ${marketHashName}:`, err);
    return null;
  }
}

async function fetchCsfloatLowestPrice(
  marketHashName: string,
  apiKey: string,
): Promise<CachedCsfloatPrice | null> {
  const trimmedKey = apiKey.trim();
  if (!trimmedKey) return null;
  const key = `csfloat:${marketHashName}`;
  try {
    return await csfloatQueue.enqueue(key, async () => {
      const url = `https://csfloat.com/api/v1/listings?market_hash_name=${encodeURIComponent(
        marketHashName,
      )}&type=buy_now&sort_by=lowest_price&limit=1`;
      const res = await fetch(url, {
        headers: {
          Authorization: trimmedKey,
          Accept: 'application/json',
        },
      });

      const remaining = parseIntHeader(res.headers.get('x-ratelimit-remaining'));
      const resetSec = parseIntHeader(res.headers.get('x-ratelimit-reset'));
      const resetAtMs = resetSec !== null ? resetSec * 1000 : null;
      csfloatQueue.reportRateLimit(remaining, resetAtMs);

      if (res.status === 429) {
        const retryAfterMs =
          parseRetryAfter(res.headers.get('retry-after')) ??
          (resetAtMs !== null && resetAtMs > Date.now() ? resetAtMs - Date.now() : null);
        throw new HttpStatusError(429, 'CSFloat 429 rate limit', retryAfterMs);
      }
      if (!res.ok) return null;

      const payload = (await res.json()) as unknown;
      const parsed = parseCsfloatListingsResponse(payload);
      const entry: CachedCsfloatPrice = {
        lowestUsd: parsed.lowestUsd,
        listingId: parsed.listingId,
        updatedAt: Date.now(),
      };
      await setCachedCsfloatPrice(marketHashName, entry).catch(() => undefined);
      return entry;
    });
  } catch (err) {
    console.warn(`[SIH Zen] CSFloat price failed for ${marketHashName}:`, err);
    return null;
  }
}

export function pickPrimaryPrice(
  source: PriceSource,
  steamLowest: number | null,
  steamMedian: number | null,
  skinportMin: number | null,
  skinportSuggested: number | null,
  csfloatLowest: number | null,
): { price: number | null; usedSource: PriceSource | null } {
  const candidates: Array<{ source: PriceSource; value: number | null }> =
    source === 'steam'
      ? [
          { source: 'steam', value: steamLowest ?? steamMedian },
          { source: 'skinport', value: skinportMin ?? skinportSuggested },
          { source: 'csfloat', value: csfloatLowest },
        ]
      : source === 'csfloat'
        ? [
            { source: 'csfloat', value: csfloatLowest },
            { source: 'skinport', value: skinportMin ?? skinportSuggested },
            { source: 'steam', value: steamLowest ?? steamMedian },
          ]
        : [
            { source: 'skinport', value: skinportMin ?? skinportSuggested },
            { source: 'steam', value: steamLowest ?? steamMedian },
            { source: 'csfloat', value: csfloatLowest },
          ];

  for (const c of candidates) {
    if (c.value !== null && Number.isFinite(c.value) && c.value >= 0) {
      return { price: c.value, usedSource: c.source };
    }
  }
  return { price: null, usedSource: null };
}

export interface GetPricesOptions {
  fetchLivePrimary?: boolean;
  fetchLiveSteam?: boolean;
  fetchCsfloat?: boolean;
}

export async function getPricesBatch(
  currency: ResolvedCurrencyCode,
  items: PriceQueryItem[],
  options: GetPricesOptions = {},
): Promise<Record<string, ItemPriceData>> {
  const settings = await getSettings();
  const ttlMs = Math.max(1, settings.cacheTtlMinutes) * 60 * 1000;
  const output: Record<string, ItemPriceData> = {};

  // Group unique names by appId
  const byApp = new Map<number, Set<string>>();
  for (const item of items) {
    if (!item.marketHashName) continue;
    let set = byApp.get(item.appId);
    if (!set) {
      set = new Set();
      byApp.set(item.appId, set);
    }
    set.add(item.marketHashName);
  }

  const hasCs2 = byApp.has(730);
  const usdRate = hasCs2 ? await getUsdToCurrencyRate(currency) : 1;

  for (const [appId, nameSet] of byApp.entries()) {
    const names = Array.from(nameSet);
    const loadCdnSteam = appId === 730;
    const loadCdnCsfloat =
      appId === 730 && (settings.priceSource === 'csfloat' || Boolean(options.fetchCsfloat));

    const [skinportMap, cachedSteam, cachedCsfloat, cdnSteam, cdnCsfloat] = await Promise.all([
      SKINPORT_SUPPORTED_APPS.has(appId)
        ? getSkinportBulkMap(appId, currency)
        : Promise.resolve<Record<string, SkinportItemEntry>>({}),
      getCachedSteamPrices(appId, currency, names, ttlMs),
      appId === 730
        ? getCachedCsfloatPrices(names, ttlMs)
        : Promise.resolve<Map<string, CachedCsfloatPrice>>(new Map()),
      loadCdnSteam
        ? fetchCdnFeed('steam')
        : Promise.resolve<Record<string, CdnParsedEntry>>({}),
      loadCdnCsfloat
        ? fetchCdnFeed('csfloat')
        : Promise.resolve<Record<string, CdnParsedEntry>>({}),
    ]);

    const livePromises: Promise<void>[] = [];

    for (const name of names) {
      const sp = skinportMap[name];
      const st = cachedSteam.get(name) ?? null;
      const csf = cachedCsfloat.get(name) ?? null;
      const cdnSt = cdnSteam[name];
      const cdnCsf = cdnCsfloat[name];

      const csfloatLowestUsd = csf?.lowestUsd ?? cdnCsf?.min ?? null;
      const csfloatLowest =
        csfloatLowestUsd !== null ? roundMoney(csfloatLowestUsd * usdRate) : null;

      const skinportMin = sp?.min ?? null;
      const skinportSuggested = sp?.suggested ?? null;
      const steamLowest =
        st?.lowest ?? (cdnSt?.min !== undefined && cdnSt.min !== null ? roundMoney(cdnSt.min * usdRate) : null);
      const steamMedian =
        st?.median ?? (cdnSt?.suggested !== undefined && cdnSt.suggested !== null ? roundMoney(cdnSt.suggested * usdRate) : null);

      const picked = pickPrimaryPrice(
        settings.priceSource,
        steamLowest,
        steamMedian,
        skinportMin,
        skinportSuggested,
        csfloatLowest,
      );

      const entry: ItemPriceData = {
        marketHashName: name,
        appId,
        currency,
        primaryPrice: picked.price,
        primarySource: picked.usedSource,
        steamLowest,
        steamMedian,
        steamVolume: st?.volume ?? null,
        skinportMin,
        skinportSuggested,
        skinportMedian: sp?.median ?? null,
        skinportQty: sp ? sp.quantity : null,
        skinportUrl: sp?.marketPage ?? sp?.itemPage,
        csfloatLowest,
        csfloatLowestUsd,
        csfloatListingId: csf?.listingId ?? null,
        updatedAt: st?.updatedAt ?? csf?.updatedAt ?? Date.now(),
      };
      output[`${appId}:${name}`] = entry;

      const shouldFetchSteam =
        !st &&
        (options.fetchLiveSteam ||
          (options.fetchLivePrimary &&
            (settings.priceSource === 'steam' ||
              (settings.priceSource === 'skinport' && !sp && !cdnSt))));

      if (shouldFetchSteam) {
        livePromises.push(
          fetchSteamPriceOverview(appId, currency, name, settings.rateLimitMs).then((fetched) => {
            if (!fetched) return;
            entry.steamLowest = fetched.lowest;
            entry.steamMedian = fetched.median;
            entry.steamVolume = fetched.volume;
            entry.updatedAt = fetched.updatedAt;
            const repicked = pickPrimaryPrice(
              settings.priceSource,
              entry.steamLowest,
              entry.steamMedian,
              entry.skinportMin,
              entry.skinportSuggested,
              entry.csfloatLowest,
            );
            entry.primaryPrice = repicked.price;
            entry.primarySource = repicked.usedSource;
          }),
        );
      }

      const shouldFetchCsfloat =
        appId === 730 &&
        Boolean(settings.csfloatApiKey.trim()) &&
        !csf &&
        (options.fetchCsfloat || (options.fetchLivePrimary && settings.priceSource === 'csfloat'));

      if (shouldFetchCsfloat) {
        livePromises.push(
          fetchCsfloatLowestPrice(name, settings.csfloatApiKey).then((fetched) => {
            if (!fetched) return;
            entry.csfloatLowestUsd = fetched.lowestUsd;
            entry.csfloatListingId = fetched.listingId ?? null;
            entry.csfloatLowest =
              fetched.lowestUsd !== null ? roundMoney(fetched.lowestUsd * usdRate) : null;
            entry.updatedAt = fetched.updatedAt;
            const repicked = pickPrimaryPrice(
              settings.priceSource,
              entry.steamLowest,
              entry.steamMedian,
              entry.skinportMin,
              entry.skinportSuggested,
              entry.csfloatLowest,
            );
            entry.primaryPrice = repicked.price;
            entry.primarySource = repicked.usedSource;
          }),
        );
      }
    }

    if (livePromises.length > 0) {
      await Promise.all(livePromises);
    }
  }

  return output;
}
