import { DEFAULT_SETTINGS } from '../shared/constants';
import { resolveLanguage, setActiveLanguage, t, type TranslationKey } from '../shared/i18n';
import { resetSettings } from '../shared/storage';
import type {
  CurrencyCode,
  ExtensionSettings,
  LanguageSetting,
  PriceSource,
  QuickSellMode,
} from '../shared/types';
import { webext } from '../shared/webext';
import { clearNode, el } from '../content/common/dom';
import {
  bgClearCache,
  bgGetCacheStats,
  bgGetSettings,
  bgUpdateSettings,
} from '../content/common/messenger';

type TabId = 'general' | 'pricing' | 'inventory' | 'trades' | 'backup';

const CURRENCIES: CurrencyCode[] = [
  'AUTO',
  'EUR',
  'USD',
  'GBP',
  'CHF',
  'CAD',
  'AUD',
  'PLN',
  'BRL',
  'RUB',
  'TRY',
  'CNY',
  'JPY',
  'NOK',
  'SEK',
  'DKK',
  'CZK',
];

function toast(msg: string): void {
  document.querySelectorAll('.toast').forEach((n) => n.remove());
  const node = el('div', { className: 'toast', text: msg });
  document.body.appendChild(node);
  window.setTimeout(() => node.remove(), 2600);
}

async function initOptions(): Promise<void> {
  const root = document.getElementById('app');
  if (!root) return;

  let settings: ExtensionSettings = await bgGetSettings();
  let activeTab: TabId = 'general';

  const applyLang = () => {
    const lang = resolveLanguage(settings.language, webext.i18n.getUILanguage());
    setActiveLanguage(lang);
    document.documentElement.lang = lang;
    return lang;
  };

  let lang = applyLang();

  const patchSetting = async (patch: Partial<ExtensionSettings>, rerender = false) => {
    settings = await bgUpdateSettings(patch);
    lang = applyLang();
    toast(t('saved'));
    if (rerender) await render();
  };

  const renderField = (labelText: string, control: Node, hint?: string) =>
    el('div', { className: 'field-row' }, [
      el('div', { className: 'field-label', text: labelText }),
      el('div', {}, [control, hint ? el('div', { className: 'field-hint', text: hint }) : null]),
    ]);

  const renderCheckbox = (labelText: string, checked: boolean, onChange: (val: boolean) => void) => {
    const cb = el('input', { type: 'checkbox', checked });
    cb.addEventListener('change', () => onChange(cb.checked));
    return el('label', { className: 'check-row' }, [cb, el('span', { text: labelText })]);
  };

  const render = async (): Promise<void> => {
    clearNode(root);

    const langSwitch = el('div', { className: 'lang-switch' }, [
      el('button', {
        type: 'button',
        className: `lang-btn${settings.language === 'auto' ? ' is-active' : ''}`,
        text: 'AUTO',
        on: { click: () => void patchSetting({ language: 'auto' }, true) },
      }),
      el('button', {
        type: 'button',
        className: `lang-btn${settings.language === 'en' ? ' is-active' : ''}`,
        text: 'EN',
        on: { click: () => void patchSetting({ language: 'en' }, true) },
      }),
      el('button', {
        type: 'button',
        className: `lang-btn${settings.language === 'fr' ? ' is-active' : ''}`,
        text: 'FR',
        on: { click: () => void patchSetting({ language: 'fr' }, true) },
      }),
    ]);

    const header = el('div', { className: 'opt-header' }, [
      el('div', { className: 'opt-brand' }, [
        el('img', {
          className: 'opt-logo',
          src: webext.runtime.getURL('icons/icon-96.png'),
          alt: 'SIH Zen',
        }),
        el('div', {}, [
          el('h1', { className: 'opt-title', text: t('optTitle') }),
          el('p', { className: 'opt-subtitle', text: t('optSubtitle') }),
        ]),
      ]),
      langSwitch,
    ]);

    const tabs: Array<{ id: TabId; labelKey: TranslationKey }> = [
      { id: 'general', labelKey: 'optTabGeneral' },
      { id: 'pricing', labelKey: 'optTabPricing' },
      { id: 'inventory', labelKey: 'optTabInventory' },
      { id: 'trades', labelKey: 'optTabTrades' },
      { id: 'backup', labelKey: 'optTabBackup' },
    ];

    const tabBar = el(
      'div',
      { className: 'opt-tabs' },
      tabs.map((tab) =>
        el('button', {
          type: 'button',
          className: `tab-btn${activeTab === tab.id ? ' is-active' : ''}`,
          text: t(tab.labelKey),
          on: {
            click: () => {
              activeTab = tab.id;
              void render();
            },
          },
        }),
      ),
    );

    const card = el('div', { className: 'opt-card' });

    if (activeTab === 'general') {
      const langSel = el('select', { className: 'field-select' }, [
        el('option', { value: 'auto', text: t('optLanguageAuto') }),
        el('option', { value: 'en', text: 'English' }),
        el('option', { value: 'fr', text: 'Français' }),
      ]);
      langSel.value = settings.language;
      langSel.addEventListener('change', () =>
        void patchSetting({ language: langSel.value as LanguageSetting }, true),
      );

      const curSel = el(
        'select',
        { className: 'field-select' },
        CURRENCIES.map((c) =>
          el('option', { value: c, text: c === 'AUTO' ? t('popupCurrencyAuto') : c }),
        ),
      );
      curSel.value = settings.currency;
      curSel.addEventListener('change', () =>
        void patchSetting({ currency: curSel.value as CurrencyCode }),
      );

      const appIdSel = el('select', { className: 'field-select' }, [
        el('option', { value: '730', text: 'CS2 (730)' }),
        el('option', { value: '440', text: 'TF2 (440)' }),
        el('option', { value: '570', text: 'Dota 2 (570)' }),
        el('option', { value: '252490', text: 'Rust (252490)' }),
        el('option', { value: '753', text: 'Steam (753)' }),
      ]);
      appIdSel.value = String(settings.defaultAppId);
      appIdSel.addEventListener('change', () =>
        void patchSetting({ defaultAppId: Number.parseInt(appIdSel.value, 10) || 730 }),
      );

      const steamFeeInput = el('input', {
        type: 'number',
        className: 'field-input',
        value: String(settings.steamFeePercent),
        attrs: { min: '0', max: '30', step: '0.5' },
      });
      steamFeeInput.addEventListener('change', () =>
        void patchSetting({ steamFeePercent: Number.parseFloat(steamFeeInput.value) || 0 }),
      );

      const pubFeeInput = el('input', {
        type: 'number',
        className: 'field-input',
        value: String(settings.publisherFeePercent),
        attrs: { min: '0', max: '30', step: '0.5' },
      });
      pubFeeInput.addEventListener('change', () =>
        void patchSetting({ publisherFeePercent: Number.parseFloat(pubFeeInput.value) || 0 }),
      );

      card.append(
        renderField(t('optLanguage'), langSel),
        renderField(t('optCurrency'), curSel),
        renderField(t('optDefaultAppId'), appIdSel),
        renderField(t('optSteamFee'), steamFeeInput),
        renderField(t('optPublisherFee'), pubFeeInput),
      );
    } else if (activeTab === 'pricing') {
      const srcSel = el('select', { className: 'field-select' }, [
        el('option', { value: 'skinport', text: t('sourceSkinport') }),
        el('option', { value: 'steam', text: t('sourceSteam') }),
        el('option', { value: 'csfloat', text: t('sourceCsfloat') }),
      ]);
      srcSel.value = settings.priceSource;
      srcSel.addEventListener('change', () =>
        void patchSetting({ priceSource: srcSel.value as PriceSource }),
      );

      const ttlInput = el('input', {
        type: 'number',
        className: 'field-input',
        value: String(settings.cacheTtlMinutes),
        attrs: { min: '5', max: '1440' },
      });
      ttlInput.addEventListener('change', () =>
        void patchSetting({ cacheTtlMinutes: Math.max(5, Number.parseInt(ttlInput.value, 10) || 30) }),
      );

      const delayInput = el('input', {
        type: 'number',
        className: 'field-input',
        value: String(settings.rateLimitMs),
        attrs: { min: '500', max: '10000', step: '100' },
      });
      delayInput.addEventListener('change', () =>
        void patchSetting({ rateLimitMs: Math.max(500, Number.parseInt(delayInput.value, 10) || 1500) }),
      );

      const floatUrlInput = el('input', {
        type: 'url',
        className: 'field-input',
        value: settings.floatServerUrl,
        placeholder: 'https://api.csfloat.com',
      });
      floatUrlInput.addEventListener('change', () =>
        void patchSetting({ floatServerUrl: floatUrlInput.value.trim() }),
      );

      const csfloatKeyInput = el('input', {
        type: 'password',
        className: 'field-input',
        value: settings.csfloatApiKey,
        placeholder: '••••••••',
      });
      csfloatKeyInput.addEventListener('change', () =>
        void patchSetting({ csfloatApiKey: csfloatKeyInput.value.trim() }),
      );

      const pricempireInput = el('input', {
        type: 'password',
        className: 'field-input',
        value: settings.pricempireApiKey,
        placeholder: '••••••••',
      });
      pricempireInput.addEventListener('change', () =>
        void patchSetting({ pricempireApiKey: pricempireInput.value.trim() }),
      );

      card.append(
        renderField(t('optPrimarySource'), srcSel),
        renderField(t('optCacheTtl'), ttlInput),
        renderField(t('optRateLimit'), delayInput),
        renderField(t('optFloatServer'), floatUrlInput, t('optFloatServerHint')),
        renderField(t('optCsfloatKey'), csfloatKeyInput, t('optCsfloatKeyHint')),
        renderField(t('optPricempireKey'), pricempireInput, t('optPricempireKeyHint')),
      );
    } else if (activeTab === 'inventory') {
      const qsModeSel = el('select', { className: 'field-select' }, [
        el('option', { value: 'undercut_cent', text: t('optQuickSellUndercut') }),
        el('option', { value: 'exact', text: t('optQuickSellExact') }),
        el('option', { value: 'percent', text: t('optQuickSellPercent') }),
      ]);
      qsModeSel.value = settings.quickSellMode;
      qsModeSel.addEventListener('change', () =>
        void patchSetting({ quickSellMode: qsModeSel.value as QuickSellMode }),
      );

      const qsOffsetInput = el('input', {
        type: 'number',
        className: 'field-input',
        value: String(settings.quickSellOffsetPercent),
        attrs: { min: '-50', max: '100', step: '0.5' },
      });
      qsOffsetInput.addEventListener('change', () =>
        void patchSetting({ quickSellOffsetPercent: Number.parseFloat(qsOffsetInput.value) || 0 }),
      );

      card.append(
        renderField(t('optQuickSellMode'), qsModeSel),
        renderField(t('optQuickSellOffset'), qsOffsetInput),
        renderCheckbox(t('optAutoLoadPrices'), settings.autoLoadPrices, (val) =>
          void patchSetting({ autoLoadPrices: val }),
        ),
        renderCheckbox(t('optDefaultStack'), settings.defaultStackDuplicates, (val) =>
          void patchSetting({ defaultStackDuplicates: val }),
        ),
        renderCheckbox(t('optShowStickers'), settings.showStickerValues, (val) =>
          void patchSetting({ showStickerValues: val }),
        ),
        renderCheckbox(t('optShowTradeLocks'), settings.showTradeLocks, (val) =>
          void patchSetting({ showTradeLocks: val }),
        ),
      );
    } else if (activeTab === 'trades') {
      const thresholdInput = el('input', {
        type: 'number',
        className: 'field-input',
        value: String(settings.tradeImbalanceWarningPercent),
        attrs: { min: '1', max: '99' },
      });
      thresholdInput.addEventListener('change', () =>
        void patchSetting({
          tradeImbalanceWarningPercent: Math.max(1, Number.parseInt(thresholdInput.value, 10) || 20),
        }),
      );

      const intervalInput = el('input', {
        type: 'number',
        className: 'field-input',
        value: String(settings.tradeCheckIntervalMinutes),
        attrs: { min: '2', max: '60' },
      });
      intervalInput.addEventListener('change', () =>
        void patchSetting({
          tradeCheckIntervalMinutes: Math.max(2, Number.parseInt(intervalInput.value, 10) || 5),
        }),
      );

      card.append(
        renderField(t('optImbalanceThreshold'), thresholdInput),
        renderCheckbox(t('optWarnEmptyReceive'), settings.warnOnEmptyReceive, (val) =>
          void patchSetting({ warnOnEmptyReceive: val }),
        ),
        renderCheckbox(t('optTradeNotif'), settings.enableTradeNotifications, (val) =>
          void patchSetting({ enableTradeNotifications: val }),
        ),
        renderField(t('optTradeInterval'), intervalInput),
      );
    } else if (activeTab === 'backup') {
      const stats = await bgGetCacheStats();
      const info = el('div', { className: 'info-box' }, [
        el('div', {
          text: t('optCacheSummary', {
            steam: stats.steamEntries,
            floats: stats.floatEntries,
            apps: stats.skinportApps.length > 0 ? stats.skinportApps.join(', ') : t('none'),
          }),
        }),
        el('div', {
          text: t('optCacheSize', { kb: (stats.approxBytes / 1024).toFixed(1) }),
        }),
      ]);

      const exportBtn = el('button', {
        type: 'button',
        className: 'btn btn-primary',
        text: t('optExport'),
        on: {
          click: () => {
            const blob = new Blob([JSON.stringify(settings, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'sih-zen-settings.json';
            a.click();
            URL.revokeObjectURL(url);
          },
        },
      });

      const fileInput = el('input', {
        type: 'file',
        attrs: { accept: 'application/json' },
        style: { display: 'none' },
      });
      fileInput.addEventListener('change', async () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        try {
          const parsed = JSON.parse(await file.text()) as Partial<ExtensionSettings>;
          const merged: Partial<ExtensionSettings> = {};
          for (const key of Object.keys(DEFAULT_SETTINGS) as Array<keyof ExtensionSettings>) {
            if (key in parsed) {
              (merged as Record<string, unknown>)[key] = parsed[key];
            }
          }
          await patchSetting(merged, true);
          toast(t('optImportSuccess'));
        } catch {
          toast(t('optImportError'));
        }
      });

      const importBtn = el('button', {
        type: 'button',
        className: 'btn',
        text: t('optImport'),
        on: { click: () => fileInput.click() },
      });

      const clearBtn = el('button', {
        type: 'button',
        className: 'btn',
        text: t('optClearCache'),
        on: {
          click: async () => {
            await bgClearCache();
            toast(t('popupCacheCleared'));
            await render();
          },
        },
      });

      const resetBtn = el('button', {
        type: 'button',
        className: 'btn btn-danger',
        text: t('optResetDefaults'),
        on: {
          click: async () => {
            if (!window.confirm(t('optResetConfirm'))) return;
            settings = await resetSettings();
            lang = applyLang();
            toast(t('saved'));
            await render();
          },
        },
      });

      card.append(info, el('div', { className: 'btn-row' }, [exportBtn, importBtn, fileInput, clearBtn, resetBtn]));
    }

    root.append(header, tabBar, card);
    void lang;
  };

  await render();
}

void initOptions();
