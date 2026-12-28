import { describe, expect, it } from 'vitest';
import { sanitizeSettings } from '../src/shared/storage';
import type { ExtensionSettings } from '../src/shared/types';

describe('sanitizeSettings', () => {
  it('heals corrupted display labels saved from legacy <option> bug', () => {
    const dirty = {
      currency: 'EUR (€)',
      priceSource: 'Skinport + Steam',
      language: 'Français',
      quickSellMode: 'Décalage en pourcentage',
      defaultAppId: 'CS2 (730)',
    } as unknown as Partial<ExtensionSettings>;

    const { settings, changed } = sanitizeSettings(dirty);
    expect(changed).toBe(true);
    expect(settings.currency).toBe('EUR');
    expect(settings.priceSource).toBe('skinport');
    expect(settings.language).toBe('fr');
    expect(settings.quickSellMode).toBe('percent');
    expect(settings.defaultAppId).toBe(730);
  });

  it('maps auto currency and alternative price source labels cleanly', () => {
    const res1 = sanitizeSettings({
      currency: 'Auto (Portefeuille Steam)' as unknown as ExtensionSettings['currency'],
      priceSource: 'Marché Steam' as unknown as ExtensionSettings['priceSource'],
      language: 'English' as unknown as ExtensionSettings['language'],
    });
    expect(res1.changed).toBe(true);
    expect(res1.settings.currency).toBe('AUTO');
    expect(res1.settings.priceSource).toBe('steam');
    expect(res1.settings.language).toBe('en');

    const res2 = sanitizeSettings({
      currency: 'USD ($)' as unknown as ExtensionSettings['currency'],
      priceSource: 'CSFloat' as unknown as ExtensionSettings['priceSource'],
    });
    expect(res2.changed).toBe(true);
    expect(res2.settings.currency).toBe('USD');
    expect(res2.settings.priceSource).toBe('csfloat');
  });

  it('leaves valid settings unchanged', () => {
    const res = sanitizeSettings({
      currency: 'EUR',
      priceSource: 'csfloat',
      language: 'fr',
      quickSellMode: 'exact',
      defaultAppId: 730,
    });
    expect(res.changed).toBe(false);
    expect(res.settings.currency).toBe('EUR');
    expect(res.settings.priceSource).toBe('csfloat');
  });
});
