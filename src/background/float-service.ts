import { DEFAULT_FLOAT_SERVER_URL } from '../shared/constants';
import { getDopplerPhase } from '../shared/cs2-parser';
import { getCachedFloat, getSettings, setCachedFloat } from '../shared/storage';
import type { FloatInspectData, FloatInspectResult } from '../shared/types';

interface RawInspectResponse {
  iteminfo?: RawInspectFields;
  floatvalue?: number;
  paintseed?: number;
  paintindex?: number;
  defindex?: number;
  min?: number;
  max?: number;
  stickers?: Array<{ name?: string; wear?: number; slot?: number }>;
  error?: string;
}

interface RawInspectFields {
  floatvalue?: number;
  paintseed?: number;
  paintindex?: number;
  defindex?: number;
  min?: number;
  max?: number;
  stickers?: Array<{ name?: string; wear?: number; slot?: number }>;
}

export async function inspectFloat(inspectLink: string): Promise<FloatInspectResult> {
  if (!inspectLink || !inspectLink.includes('csgo_econ_action_preview')) {
    return { ok: false, error: 'invalid_link', message: 'Invalid CS2 inspect link.' };
  }

  const cached = await getCachedFloat(inspectLink);
  if (cached) {
    return { ok: true, data: cached };
  }

  const settings = await getSettings();
  const baseUrl = (settings.floatServerUrl || DEFAULT_FLOAT_SERVER_URL).trim().replace(/\/+$/, '');
  const endpoint = `${baseUrl}/?url=${encodeURIComponent(inspectLink)}`;

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (settings.csfloatApiKey.trim()) {
    headers.Authorization = settings.csfloatApiKey.trim();
  }

  try {
    const res = await fetch(endpoint, { method: 'GET', headers });
    if (res.status === 429) {
      return { ok: false, error: 'rate_limited', message: 'Float API rate limit exceeded.' };
    }
    if (res.status === 401 || res.status === 403 || res.status === 404) {
      return {
        ok: false,
        error: 'server_required',
        message: `Float endpoint returned HTTP ${res.status}.`,
      };
    }
    if (!res.ok) {
      return {
        ok: false,
        error: 'network_error',
        message: `HTTP ${res.status}`,
      };
    }

    const raw = (await res.json()) as RawInspectResponse;
    const info: RawInspectFields = raw.iteminfo ?? raw;
    if (typeof info.floatvalue !== 'number' || !Number.isFinite(info.floatvalue)) {
      return {
        ok: false,
        error: 'network_error',
        message: raw.error ?? 'Missing floatvalue in response.',
      };
    }

    const paintIndex = typeof info.paintindex === 'number' ? info.paintindex : null;
    const data: FloatInspectData = {
      inspectLink,
      floatValue: info.floatvalue,
      paintSeed: typeof info.paintseed === 'number' ? info.paintseed : null,
      paintIndex,
      defIndex: typeof info.defindex === 'number' ? info.defindex : null,
      dopplerPhase: getDopplerPhase(paintIndex),
      minWear: typeof info.min === 'number' ? info.min : null,
      maxWear: typeof info.max === 'number' ? info.max : null,
      stickers: Array.isArray(info.stickers) ? info.stickers : undefined,
      fetchedAt: Date.now(),
    };

    await setCachedFloat(data);
    return { ok: true, data };
  } catch (err) {
    return {
      ok: false,
      error: 'network_error',
      message: err instanceof Error ? err.message : 'Network error',
    };
  }
}
