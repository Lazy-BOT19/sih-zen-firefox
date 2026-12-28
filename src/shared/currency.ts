import { STEAM_CURRENCIES } from './constants';
import type { ResolvedCurrencyCode } from './types';

/**
 * Parses a Steam localized price string into major currency units (e.g. 12.34).
 * Handles formats like:
 * - "$1,234.56", "CDN$ 12.34", "A$ 5.00"
 * - "12,34€", "1.234,56€", "12,--€", "1 234,56€"
 * - "£0.03", "R$ 15,90", "¥ 500", "1 234,56 pуб.", "12,50 zł"
 */
export function parseSteamPrice(raw: string | null | undefined): number | null {
  if (!raw) return null;

  // Normalize non-breaking spaces and strip European dash decimals like "12,--€"
  let cleaned = raw
    .replace(/\u00a0|\u202f/g, ' ')
    .replace(/([0-9]+)[.,]--/g, '$1.00')
    .replace(/--/g, '00')
    .trim();

  // Keep only digits, separators (., ,), and spaces between digits
  const numericMatch = cleaned.match(/[0-9][0-9\s.,]*/);
  if (!numericMatch) return null;

  let numStr = numericMatch[0].replace(/\s+/g, '');
  // Trim trailing punctuation left over from currency abbreviations (e.g. "pуб.")
  numStr = numStr.replace(/[.,]+$/, '');
  if (!numStr) return null;

  const lastDot = numStr.lastIndexOf('.');
  const lastComma = numStr.lastIndexOf(',');

  if (lastDot !== -1 && lastComma !== -1) {
    // Whichever separator appears last is the decimal separator.
    if (lastComma > lastDot) {
      numStr = numStr.replace(/\./g, '').replace(',', '.');
    } else {
      numStr = numStr.replace(/,/g, '');
    }
  } else if (lastComma !== -1) {
    const afterComma = numStr.length - lastComma - 1;
    const commaCount = (numStr.match(/,/g) ?? []).length;
    if (commaCount === 1 && afterComma <= 2) {
      numStr = numStr.replace(',', '.');
    } else {
      numStr = numStr.replace(/,/g, '');
    }
  } else if (lastDot !== -1) {
    const afterDot = numStr.length - lastDot - 1;
    const dotCount = (numStr.match(/\./g) ?? []).length;
    if (dotCount > 1 || (afterDot === 3 && numStr.length > 4)) {
      numStr = numStr.replace(/\./g, '');
    }
  }

  const parsed = Number.parseFloat(numStr);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export function formatCurrency(
  amount: number | null | undefined,
  currencyCode: ResolvedCurrencyCode = 'EUR',
  locale?: string,
): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) {
    return '—';
  }
  const effectiveLocale = locale === 'fr' ? 'fr-FR' : locale === 'en' ? 'en-US' : undefined;
  try {
    return new Intl.NumberFormat(effectiveLocale, {
      style: 'currency',
      currency: currencyCode,
      minimumFractionDigits: currencyCode === 'JPY' ? 0 : 2,
      maximumFractionDigits: currencyCode === 'JPY' ? 0 : 2,
    }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currencyCode}`;
  }
}

export function toMinorUnits(amount: number, currencyCode: ResolvedCurrencyCode = 'EUR'): number {
  if (currencyCode === 'JPY') {
    return Math.round(amount);
  }
  return Math.round(amount * 100);
}

export function fromMinorUnits(minor: number, currencyCode: ResolvedCurrencyCode = 'EUR'): number {
  if (currencyCode === 'JPY') {
    return minor;
  }
  return minor / 100;
}

export function resolveSteamCurrencyCode(
  walletCurrencyId: number | null | undefined,
  fallback: ResolvedCurrencyCode = 'EUR',
): ResolvedCurrencyCode {
  if (walletCurrencyId && STEAM_CURRENCIES[walletCurrencyId]) {
    return STEAM_CURRENCIES[walletCurrencyId].code;
  }
  return fallback;
}
