import { CURRENCY_CODE_TO_STEAM_ID, SKINPORT_SUPPORTED_APPS } from '../shared/constants';
import { parseSteamPrice } from '../shared/currency';
import {
  getCachedSteamPrices,
  getSettings,
  getSkinportCache,
  setCachedSteamPrice,
  setSkinportCache,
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

const steamQueue = new RateLimitedQueue({ minIntervalMs: 1500, maxRetries: 2 });
const csfloatQueue = new RateLimitedQueue({ minIntervalMs: 750, maxRetries: 2 });
const skinportInFlight = new Map<string, Promise<Record<string, SkinportItemEntry>>>();

interface SkinportApiRow {
  market_hash_name: string;
  suggested_price: number | null;
  min_price: number | null;
  median_price: number | null;
  quantity: number;
  item_page?: string;
  market_page?: string;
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
    if (cached) return cached;
  }

  const inflightKey = `${appId}:${currency}`;
  const existing = skinportInFlight.get(inflightKey);
  if (existing) return existing;

  const task = (async (): Promise<Record<string, SkinportItemEntry>> => {
    try {
      const url = `https://api.skinport.com/v1/items?app_id=${appId}&currency=${currency}`;
      const res = await fetch(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) {
        throw new HttpStatusError(res.status, `Skinport HTTP ${res.status}`);
      }
      const rows = (await res.json()) as SkinportApiRow[];
      const map: Record<string, SkinportItemEntry> = {};
      for (const row of rows) {
        if (!row.market_hash_name) continue;
        map[row.market_hash_name] = {
          min: typeof row.min_price === 'number' ? row.min_price : null,
          suggested: typeof row.suggested_price === 'number' ? row.suggested_price : null,
          median: typeof row.median_price === 'number' ? row.median_price : null,
          quantity: typeof row.quantity === 'number' ? row.quantity : 0,
          itemPage: row.item_page,
          marketPage: row.market_page,
        };
      }
      await setSkinportCache(appId, currency, map);
      return map;
    } catch (err) {
      console.warn('[SIH Zen] Skinport fetch failed, falling back to stale cache:', err);
      const stale = await getSkinportCache(appId, currency, true);
      return stale ?? {};
    } finally {
      skinportInFlight.delete(inflightKey);
    }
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

function parseRetryAfter(header: string | null): number | null {
  if (!header) return null;
  const seconds = Number.parseInt(header, 10);
  if (Number.isFinite(seconds) && seconds > 0) {
    return seconds * 1000;
  }
  return null;
}

async function fetchSteamPriceOverview(
  appId: number,
  currency: ResolvedCurrencyCode,
  marketHashName: string,
  minIntervalMs: number,
): Promise<CachedSteamPrice | null> {
  steamQueue.setMinInterval(minIntervalMs);
  const currencyId = CURRENCY_CODE_TO_STEAM_ID[currency] ?? 3;
  const key = `steam:${appId}:${currency}:${marketHashName}`;

  try {
    return await steamQueue.enqueue(key, async () => {
      const url = `https://steamcommunity.com/market/priceoverview/?appid=${appId}&currency=${currencyId}&market_hash_name=${encodeURIComponent(
        marketHashName,
      )}`;
      const res = await fetch(url, { credentials: 'include' });
      if (res.status === 429) {
        throw new HttpStatusError(429, 'Steam 429 rate limit', parseRetryAfter(res.headers.get('retry-after')));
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
      await setCachedSteamPrice(appId, currency, marketHashName, entry);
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
): Promise<number | null> {
  if (!apiKey.trim()) return null;
  const key = `csfloat:${marketHashName}`;
  try {
    return await csfloatQueue.enqueue(key, async () => {
      const url = `https://csfloat.com/api/v1/listings?market_hash_name=${encodeURIComponent(
        marketHashName,
      )}&sort_by=lowest_price&limit=1`;
      const res = await fetch(url, {
        headers: {
          Authorization: apiKey.trim(),
          Accept: 'application/json',
        },
      });
      if (res.status === 429) {
        throw new HttpStatusError(429, 'CSFloat 429 rate limit', parseRetryAfter(res.headers.get('retry-after')));
      }
      if (!res.ok) return null;
      const listings = (await res.json()) as Array<{ price?: number }>;
      if (Array.isArray(listings) && listings.length > 0 && typeof listings[0].price === 'number') {
        // CSFloat prices are in USD cents.
        return listings[0].price / 100;
      }
      return null;
    });
  } catch (err) {
    console.warn(`[SIH Zen] CSFloat price failed for ${marketHashName}:`, err);
    return null;
  }
}

function pickPrimaryPrice(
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

export async function getPricesBatch(
  currency: ResolvedCurrencyCode,
  items: PriceQueryItem[],
  options: { fetchLiveSteam?: boolean; fetchCsfloat?: boolean } = {},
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

  for (const [appId, nameSet] of byApp.entries()) {
    const names = Array.from(nameSet);
    const [skinportMap, cachedSteam] = await Promise.all([
      SKINPORT_SUPPORTED_APPS.has(appId)
        ? getSkinportBulkMap(appId, currency)
        : Promise.resolve<Record<string, SkinportItemEntry>>({}),
      getCachedSteamPrices(appId, currency, names, ttlMs),
    ]);

    const livePromises: Promise<void>[] = [];

    for (const name of names) {
      const sp = skinportMap[name];
      const st = cachedSteam.get(name) ?? null;

      let steamEntry = st;
      let csfloatLowest: number | null = null;

      const needsSteamFetch =
        options.fetchLiveSteam && !steamEntry && (settings.priceSource === 'steam' || !sp);

      if (needsSteamFetch) {
        livePromises.push(
          fetchSteamPriceOverview(appId, currency, name, settings.rateLimitMs).then((fetched) => {
            if (fetched) {
              const existing = output[`${appId}:${name}`];
              if (existing) {
                existing.steamLowest = fetched.lowest;
                existing.steamMedian = fetched.median;
                existing.steamVolume = fetched.volume;
                existing.updatedAt = fetched.updatedAt;
                const picked = pickPrimaryPrice(
                  settings.priceSource,
                  existing.steamLowest,
                  existing.steamMedian,
                  existing.skinportMin,
                  existing.skinportSuggested,
                  existing.csfloatLowest,
                );
                existing.primaryPrice = picked.price;
                existing.primarySource = picked.usedSource;
              }
            }
          }),
        );
      }

      if (options.fetchCsfloat && settings.csfloatApiKey && appId === 730) {
        livePromises.push(
          fetchCsfloatLowestPrice(name, settings.csfloatApiKey).then((price) => {
            if (price !== null) {
              csfloatLowest = price;
              const existing = output[`${appId}:${name}`];
              if (existing) {
                existing.csfloatLowest = price;
                const picked = pickPrimaryPrice(
                  settings.priceSource,
                  existing.steamLowest,
                  existing.steamMedian,
                  existing.skinportMin,
                  existing.skinportSuggested,
                  price,
                );
                existing.primaryPrice = picked.price;
                existing.primarySource = picked.usedSource;
              }
            }
          }),
        );
      }

      const skinportMin = sp?.min ?? null;
      const skinportSuggested = sp?.suggested ?? null;
      const steamLowest = steamEntry?.lowest ?? null;
      const steamMedian = steamEntry?.median ?? null;

      const picked = pickPrimaryPrice(
        settings.priceSource,
        steamLowest,
        steamMedian,
        skinportMin,
        skinportSuggested,
        csfloatLowest,
      );

      output[`${appId}:${name}`] = {
        marketHashName: name,
        appId,
        currency,
        primaryPrice: picked.price,
        primarySource: picked.usedSource,
        steamLowest,
        steamMedian,
        steamVolume: steamEntry?.volume ?? null,
        skinportMin,
        skinportSuggested,
        skinportMedian: sp?.median ?? null,
        skinportQty: sp ? sp.quantity : null,
        skinportUrl: sp?.marketPage ?? sp?.itemPage,
        csfloatLowest,
        updatedAt: steamEntry?.updatedAt ?? Date.now(),
      };
    }

    if (livePromises.length > 0) {
      await Promise.all(livePromises);
    }
  }

  return output;
}
