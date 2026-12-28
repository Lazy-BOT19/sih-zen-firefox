import { describe, expect, it } from 'vitest';
import {
  parseCdnCsfloatEntry,
  parseCdnSkinportEntry,
  parseCdnSteamEntry,
  parseCsfloatListingsResponse,
  pickPrimaryPrice,
} from '../src/background/pricing-service';

describe('pricing-service', () => {
  it('selects primary price according to the configured source with fallback', () => {
    expect(pickPrimaryPrice('csfloat', 15, 14, 12, 13, 10)).toEqual({
      price: 10,
      usedSource: 'csfloat',
    });
    expect(pickPrimaryPrice('steam', 15, 14, 12, 13, 10)).toEqual({
      price: 15,
      usedSource: 'steam',
    });
    expect(pickPrimaryPrice('skinport', 15, 14, 12, 13, 10)).toEqual({
      price: 12,
      usedSource: 'skinport',
    });

    // Fallbacks when preferred source is missing
    expect(pickPrimaryPrice('csfloat', 15, 14, 12, 13, null)).toEqual({
      price: 12,
      usedSource: 'skinport',
    });
    expect(pickPrimaryPrice('steam', null, null, null, null, 10)).toEqual({
      price: 10,
      usedSource: 'csfloat',
    });
    expect(pickPrimaryPrice('skinport', null, null, null, null, null)).toEqual({
      price: null,
      usedSource: null,
    });
  });

  it('parses CSFloat listings response from both { data: [...] } and array formats', () => {
    expect(
      parseCsfloatListingsResponse({
        data: [{ id: '324288155723370196', price: 2450 }],
      }),
    ).toEqual({
      lowestUsd: 24.5,
      listingId: '324288155723370196',
    });

    expect(
      parseCsfloatListingsResponse([{ id: 99, price: 1299 }]),
    ).toEqual({
      lowestUsd: 12.99,
      listingId: '99',
    });

    expect(parseCsfloatListingsResponse({ data: [] })).toEqual({
      lowestUsd: null,
      listingId: null,
    });
    expect(parseCsfloatListingsResponse(null)).toEqual({
      lowestUsd: null,
      listingId: null,
    });
  });

  it('parses CSGOTrader CDN bulk JSON entries for skinport, steam, and csfloat', () => {
    expect(parseCdnSkinportEntry({ starting_at: 3.11, suggested_price: 3.5 })).toEqual({
      min: 3.11,
      suggested: 3.5,
    });
    expect(parseCdnSkinportEntry({ starting_at: null, suggested_price: null })).toBeNull();

    expect(
      parseCdnSteamEntry({ last_24h: 4.33, last_7d: 4.18, last_30d: 3.83, last_90d: 4.66 }),
    ).toEqual({
      min: 4.33,
      suggested: 4.18,
    });
    expect(
      parseCdnSteamEntry({ last_24h: null, last_7d: 8.93, last_30d: 7.5, last_90d: 6 }),
    ).toEqual({
      min: 8.93,
      suggested: 8.93,
    });
    expect(parseCdnSteamEntry({ last_24h: null, last_7d: null })).toBeNull();

    expect(
      parseCdnCsfloatEntry({ price: 0.46, starting_at: { price: 0.44 }, highest_order: { price: 0.22 } }),
    ).toEqual({
      min: 0.44,
      suggested: 0.44,
    });
    expect(parseCdnCsfloatEntry({ price: 1190.9 })).toEqual({
      min: 1190.9,
      suggested: 1190.9,
    });
    expect(parseCdnCsfloatEntry({})).toBeNull();
  });
});
