import { CS2_WEAR_TIERS, DOPPLER_PHASES } from './constants';
import type {
  ItemActionEntry,
  ItemDescriptionEntry,
  SteamStickerInfo,
  TradeLockInfo,
  WearTierMeta,
} from './types';

export interface SpecialPrefixFlags {
  statTrak: boolean;
  souvenir: boolean;
  star: boolean;
}

const WEAR_PATTERNS: Array<{ code: WearTierMeta['code']; patterns: string[] }> = [
  { code: 'FN', patterns: ['(Factory New)', '(Neuve)'] },
  { code: 'MW', patterns: ['(Minimal Wear)', '(Très peu usée)'] },
  { code: 'FT', patterns: ['(Field-Tested)', '(Testée sur le terrain)'] },
  { code: 'WW', patterns: ['(Well-Worn)', '(Usée)'] },
  { code: 'BS', patterns: ['(Battle-Scarred)', '(Marquée par les combats)'] },
];

export function extractWearTier(marketHashName: string): WearTierMeta | null {
  for (const entry of WEAR_PATTERNS) {
    for (const pattern of entry.patterns) {
      if (marketHashName.includes(pattern)) {
        return CS2_WEAR_TIERS.find((t) => t.code === entry.code) ?? null;
      }
    }
  }
  return null;
}

export function getWearTierFromFloat(floatValue: number): WearTierMeta {
  for (const tier of CS2_WEAR_TIERS) {
    if (floatValue < tier.max) {
      return tier;
    }
  }
  return CS2_WEAR_TIERS[CS2_WEAR_TIERS.length - 1];
}

export function detectSpecialPrefix(marketHashName: string): SpecialPrefixFlags {
  return {
    statTrak: marketHashName.includes('StatTrak™'),
    souvenir: marketHashName.includes('Souvenir '),
    star: marketHashName.includes('★'),
  };
}

const MONTHS_EN: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

const MONTHS_FR: Record<string, number> = {
  janv: 0,
  jan: 0,
  févr: 1,
  fevr: 1,
  fev: 1,
  mars: 2,
  mar: 2,
  avr: 3,
  mai: 4,
  juin: 5,
  juil: 6,
  août: 7,
  aout: 7,
  sept: 8,
  sep: 8,
  oct: 9,
  nov: 10,
  déc: 11,
  dec: 11,
};

function parseFlexibleDate(text: string): Date | null {
  // English: "Tradable After Jan 04, 2027 (8:00:00) GMT"
  const enMatch = text.match(/([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})(?:\s*\((\d{1,2}):(\d{2}):(\d{2})\))?/);
  if (enMatch) {
    const mon = MONTHS_EN[enMatch[1].toLowerCase().slice(0, 3)];
    if (mon !== undefined) {
      const day = Number.parseInt(enMatch[2], 10);
      const year = Number.parseInt(enMatch[3], 10);
      const h = enMatch[4] ? Number.parseInt(enMatch[4], 10) : 0;
      const m = enMatch[5] ? Number.parseInt(enMatch[5], 10) : 0;
      const s = enMatch[6] ? Number.parseInt(enMatch[6], 10) : 0;
      return new Date(Date.UTC(year, mon, day, h, m, s));
    }
  }

  // French: "Échangeable après le 4 janv. 2027 (8:00:00) GMT"
  const frMatch = text.match(
    /(\d{1,2})\s+([A-Za-zÀ-ÿ]+)\.?\s+(\d{4})(?:\s*\((\d{1,2}):(\d{2}):(\d{2})\))?/,
  );
  if (frMatch) {
    const rawMonth = frMatch[2].toLowerCase();
    const mon = MONTHS_FR[rawMonth] ?? MONTHS_FR[rawMonth.slice(0, 4)] ?? MONTHS_FR[rawMonth.slice(0, 3)];
    if (mon !== undefined) {
      const day = Number.parseInt(frMatch[1], 10);
      const year = Number.parseInt(frMatch[3], 10);
      const h = frMatch[4] ? Number.parseInt(frMatch[4], 10) : 0;
      const m = frMatch[5] ? Number.parseInt(frMatch[5], 10) : 0;
      const s = frMatch[6] ? Number.parseInt(frMatch[6], 10) : 0;
      return new Date(Date.UTC(year, mon, day, h, m, s));
    }
  }

  return null;
}

export function parseTradeLock(
  ownerDescriptions?: ItemDescriptionEntry[],
  now: Date = new Date(),
): TradeLockInfo {
  if (!ownerDescriptions || ownerDescriptions.length === 0) {
    return { locked: false };
  }

  for (const desc of ownerDescriptions) {
    const val = desc.value ?? '';
    const isLock =
      /tradable\s+(?:&|and)?\s*marketable\s+after|tradable\s+after|échangeable\s+après|echangable\s+apres/i.test(
        val,
      );
    if (!isLock) continue;

    const unlock = parseFlexibleDate(val);
    if (!unlock) {
      return { locked: true, rawText: val };
    }
    const diffMs = unlock.getTime() - now.getTime();
    if (diffMs <= 0) {
      return { locked: false };
    }
    const daysRemaining = Math.max(1, Math.ceil(diffMs / (24 * 60 * 60 * 1000)));
    return {
      locked: true,
      unlockDate: unlock.toISOString(),
      daysRemaining,
      rawText: val,
    };
  }

  return { locked: false };
}

/**
 * Pure regex-based parser for CS2 sticker_info and keychain_info HTML snippets.
 * Safe in both browser and Node/Vitest (never uses innerHTML).
 */
export function parseStickersFromDescriptions(
  descriptions?: ItemDescriptionEntry[],
): SteamStickerInfo[] {
  if (!descriptions || descriptions.length === 0) return [];
  const results: SteamStickerInfo[] = [];

  for (const desc of descriptions) {
    const val = desc.value ?? '';
    const isSticker = val.includes('sticker_info') || /Sticker:/i.test(val) || /Autocollant\s*:/i.test(val);
    const isCharm = val.includes('keychain_info') || /Charm:/i.test(val) || /Porte-clés\s*:/i.test(val);
    if (!isSticker && !isCharm) continue;

    const kind: 'sticker' | 'charm' = isCharm ? 'charm' : 'sticker';

    const imgUrls: string[] = [];
    const imgRegex = /<img[^>]+src="([^"]+)"/gi;
    let imgMatch: RegExpExecArray | null;
    while ((imgMatch = imgRegex.exec(val)) !== null) {
      imgUrls.push(imgMatch[1]);
    }

    const labelMatch = val.match(/(?:Sticker|Autocollant|Charm|Porte-clés)\s*:\s*([^<]+)/i);
    if (labelMatch) {
      const names = labelMatch[1]
        .split(',')
        .map((n) => n.trim())
        .filter(Boolean);
      names.forEach((rawName, idx) => {
        const prefix = kind === 'charm' ? 'Charm | ' : 'Sticker | ';
        const fullName = rawName.startsWith(prefix) ? rawName : `${prefix}${rawName}`;
        results.push({
          name: fullName,
          imageUrl: imgUrls[idx],
          kind,
        });
      });
    }
  }

  return results;
}

export function getDopplerPhase(paintIndex?: number | null): string | null {
  if (paintIndex === null || paintIndex === undefined) return null;
  return DOPPLER_PHASES[paintIndex] ?? null;
}

export function extractInspectLink(
  actions?: ItemActionEntry[],
  marketActions?: ItemActionEntry[],
  ownerSteamId?: string,
  assetId?: string,
  listingId?: string,
): string | null {
  const candidates = [...(actions ?? []), ...(marketActions ?? [])];
  for (const action of candidates) {
    if (!action.link) continue;
    if (action.link.includes('csgo_econ_action_preview')) {
      let resolved = action.link;
      if (ownerSteamId) resolved = resolved.replace('%owner_steamid%', ownerSteamId);
      if (assetId) resolved = resolved.replace('%assetid%', assetId);
      if (listingId) resolved = resolved.replace('%listingid%', listingId);
      return resolved;
    }
  }
  return null;
}

export function formatFloatValue(floatValue: number): string {
  return floatValue.toFixed(9);
}

export function getSkinportItemUrl(marketHashName: string, appId = 730): string {
  const query = encodeURIComponent(marketHashName);
  return `https://skinport.com/market?appid=${appId}&search=${query}`;
}

export function getCsfloatMarketUrl(marketHashName: string): string {
  return `https://csfloat.com/search?market_hash_name=${encodeURIComponent(marketHashName)}&sort_by=lowest_price`;
}

export function getCsfloatDbUrl(marketHashName: string): string {
  return `https://csfloat.com/db?name=${encodeURIComponent(marketHashName)}`;
}

export function getSteamMarketUrl(appId: number, marketHashName: string): string {
  return `https://steamcommunity.com/market/listings/${appId}/${encodeURIComponent(marketHashName)}`;
}
