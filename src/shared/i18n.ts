import { en, type TranslationKey } from './locales/en';
import { fr } from './locales/fr';
import type { LanguageSetting, ResolvedLanguage } from './types';

const DICTS: Record<ResolvedLanguage, Record<TranslationKey, string>> = {
  en,
  fr,
};

let activeLanguage: ResolvedLanguage = 'en';

export function resolveLanguage(setting: LanguageSetting, uiLang?: string): ResolvedLanguage {
  if (setting === 'en' || setting === 'fr') {
    return setting;
  }
  const detected =
    uiLang ??
    (typeof navigator !== 'undefined' ? navigator.language : undefined) ??
    'en';
  return detected.toLowerCase().startsWith('fr') ? 'fr' : 'en';
}

export function setActiveLanguage(lang: ResolvedLanguage): void {
  activeLanguage = lang;
}

export function getActiveLanguage(): ResolvedLanguage {
  return activeLanguage;
}

export function t(
  key: TranslationKey,
  params?: Record<string, string | number>,
  langOverride?: ResolvedLanguage,
): string {
  const dict = DICTS[langOverride ?? activeLanguage] ?? DICTS.en;
  let template = dict[key] ?? DICTS.en[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      template = template.replaceAll(`{${k}}`, String(v));
    }
  }
  return template;
}

export type { TranslationKey };
