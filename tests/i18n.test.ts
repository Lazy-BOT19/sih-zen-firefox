import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveLanguage, t } from '../src/shared/i18n';
import { en } from '../src/shared/locales/en';
import { fr } from '../src/shared/locales/fr';

describe('i18n', () => {
  it('maintains 100% key parity between EN and FR dictionaries', () => {
    const enKeys = Object.keys(en).sort();
    const frKeys = Object.keys(fr).sort();
    expect(frKeys).toEqual(enKeys);
  });

  it('maintains 100% key parity between Gecko _locales EN and FR files', () => {
    const enMsg = JSON.parse(fs.readFileSync(path.resolve('public/_locales/en/messages.json'), 'utf8'));
    const frMsg = JSON.parse(fs.readFileSync(path.resolve('public/_locales/fr/messages.json'), 'utf8'));
    expect(Object.keys(frMsg).sort()).toEqual(Object.keys(enMsg).sort());
  });

  it('interpolates placeholders and resolves auto language', () => {
    expect(t('invBulkSell', { count: 7 }, 'en')).toBe('Bulk Sell (7)');
    expect(t('invBulkSell', { count: 7 }, 'fr')).toBe('Vente en masse (7)');
    expect(resolveLanguage('auto', 'fr-FR')).toBe('fr');
    expect(resolveLanguage('auto', 'en-US')).toBe('en');
    expect(resolveLanguage('fr', 'en-US')).toBe('fr');
  });
});
