import type {
  CacheStats,
  ExtensionSettings,
  FloatInspectResult,
  ItemPriceData,
  PriceQueryItem,
  ResolvedCurrencyCode,
  RuntimeMessage,
  SkinportItemEntry,
} from '../../shared/types';
import { webext } from '../../shared/webext';

export function sendBg<T>(message: RuntimeMessage): Promise<T> {
  return webext.runtime.sendMessage<T>(message);
}

export function bgGetSettings(): Promise<ExtensionSettings> {
  return sendBg<ExtensionSettings>({ type: 'GET_SETTINGS' });
}

export function bgUpdateSettings(patch: Partial<ExtensionSettings>): Promise<ExtensionSettings> {
  return sendBg<ExtensionSettings>({ type: 'UPDATE_SETTINGS', patch });
}

export function bgGetPrices(
  currency: ResolvedCurrencyCode,
  items: PriceQueryItem[],
  options: { fetchLivePrimary?: boolean; fetchLiveSteam?: boolean; fetchCsfloat?: boolean } = {},
): Promise<Record<string, ItemPriceData>> {
  return sendBg<Record<string, ItemPriceData>>({
    type: 'GET_PRICES',
    currency,
    items,
    fetchLivePrimary: options.fetchLivePrimary,
    fetchLiveSteam: options.fetchLiveSteam,
    fetchCsfloat: options.fetchCsfloat,
  });
}

export function bgGetSkinportBulk(
  appId: number,
  currency: ResolvedCurrencyCode,
  forceRefresh = false,
): Promise<Record<string, SkinportItemEntry>> {
  return sendBg<Record<string, SkinportItemEntry>>({
    type: 'GET_SKINPORT_BULK',
    appId,
    currency,
    forceRefresh,
  });
}

export function bgGetFloat(inspectLink: string): Promise<FloatInspectResult> {
  return sendBg<FloatInspectResult>({ type: 'GET_FLOAT', inspectLink });
}

export function bgGetCacheStats(): Promise<CacheStats> {
  return sendBg<CacheStats>({ type: 'GET_CACHE_STATS' });
}

export function bgClearCache(): Promise<{ ok: boolean }> {
  return sendBg<{ ok: boolean }>({ type: 'CLEAR_CACHE' });
}
