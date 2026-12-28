import { describe, expect, it } from 'vitest';
import {
  detectSpecialPrefix,
  extractInspectLink,
  extractWearTier,
  getCsfloatMarketUrl,
  getDopplerPhase,
  getWearTierFromFloat,
  parseStickersFromDescriptions,
  parseTradeLock,
} from '../src/shared/cs2-parser';

describe('cs2-parser', () => {
  it('extracts wear tiers from English and French names', () => {
    expect(extractWearTier('AK-47 | Redline (Field-Tested)')?.code).toBe('FT');
    expect(extractWearTier('M4A1-S | Printstream (Factory New)')?.code).toBe('FN');
    expect(extractWearTier('AWP | Asiimov (Battle-Scarred)')?.code).toBe('BS');
    expect(extractWearTier('AK-47 | Redline (Très peu usée)')?.code).toBe('MW');
    expect(extractWearTier('AK-47 | Redline (Usée)')?.code).toBe('WW');
    expect(extractWearTier('Kilowatt Case')).toBeNull();
  });

  it('classifies wear tier from exact float value', () => {
    expect(getWearTierFromFloat(0.0123).code).toBe('FN');
    expect(getWearTierFromFloat(0.11).code).toBe('MW');
    expect(getWearTierFromFloat(0.25).code).toBe('FT');
    expect(getWearTierFromFloat(0.41).code).toBe('WW');
    expect(getWearTierFromFloat(0.89).code).toBe('BS');
  });

  it('detects StatTrak, Souvenir, and Knife/Gloves prefixes', () => {
    expect(detectSpecialPrefix('StatTrak™ AK-47 | Vulcan (Minimal Wear)')).toEqual({
      statTrak: true,
      souvenir: false,
      star: false,
    });
    expect(detectSpecialPrefix('★ Karambit | Doppler (Factory New)')).toEqual({
      statTrak: false,
      souvenir: false,
      star: true,
    });
    expect(detectSpecialPrefix('Souvenir AWP | Dragon Lore (Field-Tested)')).toEqual({
      statTrak: false,
      souvenir: true,
      star: false,
    });
  });

  it('parses English and French trade lock dates', () => {
    const now = new Date(Date.UTC(2026, 11, 28, 12, 0, 0));
    const enLock = parseTradeLock(
      [{ value: 'Tradable After Jan 04, 2027 (8:00:00) GMT' }],
      now,
    );
    expect(enLock.locked).toBe(true);
    expect(enLock.daysRemaining).toBe(7);

    const frLock = parseTradeLock(
      [{ value: 'Échangeable après le 2 janv. 2027 (8:00:00) GMT' }],
      now,
    );
    expect(frLock.locked).toBe(true);
    expect(frLock.daysRemaining).toBe(5);

    const pastLock = parseTradeLock(
      [{ value: 'Tradable After Jan 04, 2025 (8:00:00) GMT' }],
      now,
    );
    expect(pastLock.locked).toBe(false);
  });

  it('parses applied stickers safely without innerHTML', () => {
    const stickers = parseStickersFromDescriptions([
      {
        value:
          '<div id="sticker_info"><center><img src="https://example.com/a.png"><img src="https://example.com/b.png"><br>Sticker: iBUYPOWER | Katowice 2014, Titan (Holo) | Katowice 2014</center></div>',
      },
    ]);
    expect(stickers).toHaveLength(2);
    expect(stickers[0]).toEqual({
      name: 'Sticker | iBUYPOWER | Katowice 2014',
      imageUrl: 'https://example.com/a.png',
      kind: 'sticker',
    });
    expect(stickers[1].name).toBe('Sticker | Titan (Holo) | Katowice 2014');
  });

  it('maps Doppler paint indices to phases', () => {
    expect(getDopplerPhase(415)).toBe('Ruby');
    expect(getDopplerPhase(416)).toBe('Sapphire');
    expect(getDopplerPhase(568)).toBe('Emerald');
    expect(getDopplerPhase(419)).toBe('Phase 2');
    expect(getDopplerPhase(99999)).toBeNull();
  });

  it('resolves inspect link placeholders', () => {
    const url = extractInspectLink(
      [{ name: 'Inspect', link: 'steam://rungame/730/76561202255233023/+csgo_econ_action_preview%20S%owner_steamid%A%assetid%D12345' }],
      undefined,
      '76561198000000000',
      '998877',
    );
    expect(url).toContain('S76561198000000000A998877D12345');
  });

  it('builds CSFloat marketplace search URLs targeting the exact product', () => {
    const url = getCsfloatMarketUrl('StatTrak™ AK-47 | Redline (Field-Tested)');
    expect(url.startsWith('https://csfloat.com/search?market_hash_name=')).toBe(true);
    expect(url).toContain('sort_by=lowest_price');
    expect(url).toContain(encodeURIComponent('StatTrak™ AK-47 | Redline (Field-Tested)'));

    const knifeUrl = getCsfloatMarketUrl('★ Karambit | Doppler (Factory New)');
    expect(knifeUrl).toContain(encodeURIComponent('★ Karambit | Doppler (Factory New)'));
  });
});
