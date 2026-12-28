import { describe, expect, it } from 'vitest';
import {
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
});
