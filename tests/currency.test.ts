import { describe, expect, it } from 'vitest';
import {
  formatCurrency,
  fromMinorUnits,
  parseSteamPrice,
  resolveSteamCurrencyCode,
  toMinorUnits,
} from '../src/shared/currency';

describe('currency', () => {
  it('parses Steam prices across major global formats', () => {
    expect(parseSteamPrice('$7.90')).toBeCloseTo(7.9);
    expect(parseSteamPrice('$1,234.56')).toBeCloseTo(1234.56);
    expect(parseSteamPrice('12,34€')).toBeCloseTo(12.34);
    expect(parseSteamPrice('1.234,56€')).toBeCloseTo(1234.56);
    expect(parseSteamPrice('12,--€')).toBeCloseTo(12.0);
    expect(parseSteamPrice('1 234,56 pуб.')).toBeCloseTo(1234.56);
    expect(parseSteamPrice('£0.03')).toBeCloseTo(0.03);
    expect(parseSteamPrice('R$ 15,90')).toBeCloseTo(15.9);
    expect(parseSteamPrice('¥ 500')).toBeCloseTo(500);
    expect(parseSteamPrice('CDN$ 19.99')).toBeCloseTo(19.99);
    expect(parseSteamPrice('12,50 zł')).toBeCloseTo(12.5);
    expect(parseSteamPrice('')).toBeNull();
    expect(parseSteamPrice('Free')).toBeNull();
  });

  it('converts minor and major units accurately (including JPY)', () => {
    expect(toMinorUnits(12.34, 'EUR')).toBe(1234);
    expect(fromMinorUnits(1234, 'EUR')).toBeCloseTo(12.34);
    expect(toMinorUnits(500, 'JPY')).toBe(500);
    expect(fromMinorUnits(500, 'JPY')).toBe(500);
  });

  it('formats currencies and falls back cleanly', () => {
    expect(formatCurrency(12.34, 'EUR', 'fr')).toContain('12,34');
    expect(formatCurrency(12.34, 'USD', 'en')).toContain('$12.34');
    expect(formatCurrency(null, 'EUR', 'en')).toBe('—');
  });

  it('resolves Steam currency IDs', () => {
    expect(resolveSteamCurrencyCode(1)).toBe('USD');
    expect(resolveSteamCurrencyCode(3)).toBe('EUR');
    expect(resolveSteamCurrencyCode(2)).toBe('GBP');
    expect(resolveSteamCurrencyCode(999, 'CAD')).toBe('CAD');
  });
});
