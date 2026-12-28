import { resolveLanguage, setActiveLanguage, t, type TranslationKey } from '../shared/i18n';
import type { CurrencyCode, ExtensionSettings, PriceSource } from '../shared/types';
import { webext } from '../shared/webext';
import { clearNode, el } from '../content/common/dom';
import { bgClearCache, bgGetCacheStats, bgGetSettings, bgUpdateSettings } from '../content/common/messenger';

const CURRENCY_OPTIONS: Array<{ value: CurrencyCode; labelKey?: TranslationKey; label?: string }> = [
  { value: 'AUTO', labelKey: 'popupCurrencyAuto' },
  { value: 'EUR', label: 'EUR (€)' },
  { value: 'USD', label: 'USD ($)' },
  { value: 'GBP', label: 'GBP (£)' },
  { value: 'CHF', label: 'CHF' },
  { value: 'CAD', label: 'CAD ($)' },
  { value: 'AUD', label: 'AUD ($)' },
  { value: 'PLN', label: 'PLN (zł)' },
  { value: 'BRL', label: 'BRL (R$)' },
  { value: 'CNY', label: 'CNY (¥)' },
  { value: 'JPY', label: 'JPY (¥)' },
  { value: 'RUB', label: 'RUB' },
  { value: 'TRY', label: 'TRY' },
];

const MODULE_TOGGLES: Array<{ key: keyof ExtensionSettings; labelKey: TranslationKey }> = [
  { key: 'enableInventory', labelKey: 'popupModuleInventory' },
  { key: 'enableStacking', labelKey: 'popupModuleStacking' },
  { key: 'enableQuickSell', labelKey: 'popupModuleQuickSell' },
  { key: 'enableMarket', labelKey: 'popupModuleMarket' },
  { key: 'enableTradeEvaluator', labelKey: 'popupModuleTrade' },
  { key: 'enableAntiScam', labelKey: 'popupModuleAntiScam' },
  { key: 'enableProfileBar', labelKey: 'popupModuleProfile' },
];

async function renderPopup(): Promise<void> {
  const root = document.getElementById('app');
  if (!root) return;

  let settings = await bgGetSettings();
  let lang = resolveLanguage(settings.language, webext.i18n.getUILanguage());
  setActiveLanguage(lang);

  const stats = await bgGetCacheStats();

  const render = () => {
    clearNode(root);
    document.documentElement.lang = lang;

    const enBtn = el('button', {
      type: 'button',
      className: `lang-btn${lang === 'en' ? ' is-active' : ''}`,
      text: 'EN',
      on: {
        click: async () => {
          settings = await bgUpdateSettings({ language: 'en' });
          lang = 'en';
          setActiveLanguage('en');
          render();
        },
      },
    });
    const frBtn = el('button', {
      type: 'button',
      className: `lang-btn${lang === 'fr' ? ' is-active' : ''}`,
      text: 'FR',
      on: {
        click: async () => {
          settings = await bgUpdateSettings({ language: 'fr' });
          lang = 'fr';
          setActiveLanguage('fr');
          render();
        },
      },
    });

    const header = el('div', { className: 'popup-header' }, [
      el('div', { className: 'brand-wrap' }, [
        el('img', {
          className: 'brand-icon',
          src: webext.runtime.getURL('icons/icon-48.png'),
          alt: 'SIH Zen',
        }),
        el('div', {}, [
          el('h1', { className: 'brand-title', text: t('appName') }),
          el('div', { className: 'brand-sub', text: 'Zen & Firefox' }),
        ]),
      ]),
      el('div', { className: 'lang-switch' }, [enBtn, frBtn]),
    ]);

    const sourceSelect = el('select', { className: 'field-select' }, [
      el('option', { value: 'skinport', text: t('sourceSkinport') }),
      el('option', { value: 'steam', text: t('sourceSteam') }),
      el('option', { value: 'csfloat', text: t('sourceCsfloat') }),
    ]);
    sourceSelect.value = settings.priceSource;
    sourceSelect.addEventListener('change', async () => {
      settings = await bgUpdateSettings({ priceSource: sourceSelect.value as PriceSource });
    });

    const currencySelect = el(
      'select',
      { className: 'field-select' },
      CURRENCY_OPTIONS.map((opt) =>
        el('option', {
          value: opt.value,
          text: opt.labelKey ? t(opt.labelKey) : opt.label ?? opt.value,
        }),
      ),
    );
    currencySelect.value = settings.currency;
    currencySelect.addEventListener('change', async () => {
      settings = await bgUpdateSettings({ currency: currencySelect.value as CurrencyCode });
    });

    const selectCard = el('div', { className: 'section-card select-grid' }, [
      el('div', {}, [
        el('label', { className: 'field-label', text: t('popupPriceSource') }),
        sourceSelect,
      ]),
      el('div', {}, [
        el('label', { className: 'field-label', text: t('popupCurrency') }),
        currencySelect,
      ]),
    ]);

    const toggleList = el('div', { className: 'toggle-list' });
    for (const item of MODULE_TOGGLES) {
      const cb = el('input', {
        type: 'checkbox',
        checked: Boolean(settings[item.key]),
      });
      cb.addEventListener('change', async () => {
        settings = await bgUpdateSettings({ [item.key]: cb.checked } as Partial<ExtensionSettings>);
      });

      toggleList.appendChild(
        el('label', { className: 'toggle-row' }, [
          el('span', { className: 'toggle-label', text: t(item.labelKey) }),
          el('span', { className: 'switch' }, [cb, el('span', { className: 'slider' })]),
        ]),
      );
    }

    const modulesCard = el('div', { className: 'section-card' }, [toggleList]);

    const cachePill = el('span', {
      className: 'cache-pill',
      text: t('popupCacheStats', {
        steam: stats.steamEntries,
        floats: stats.floatEntries,
        apps: stats.skinportApps.length,
      }),
    });

    const clearBtn = el('button', {
      type: 'button',
      className: 'btn btn-sm',
      text: t('popupClearCache'),
      on: {
        click: async () => {
          await bgClearCache();
          stats.steamEntries = 0;
          stats.floatEntries = 0;
          stats.skinportApps = [];
          cachePill.textContent = t('popupCacheCleared');
        },
      },
    });

    const cacheCard = el('div', { className: 'section-card cache-row' }, [cachePill, clearBtn]);

    const linksCard = el('div', { className: 'section-card' }, [
      el('div', { className: 'field-label', text: t('popupLinksTitle') }),
      el('div', { className: 'links-grid' }, [
        el('a', {
          className: 'btn',
          href: 'https://steamcommunity.com/my/inventory/',
          target: '_blank',
          rel: 'noopener noreferrer',
          text: t('popupLinkInventory'),
        }),
        el('a', {
          className: 'btn',
          href: 'https://steamcommunity.com/market/',
          target: '_blank',
          rel: 'noopener noreferrer',
          text: t('popupLinkMarket'),
        }),
        el('a', {
          className: 'btn',
          href: 'https://steamcommunity.com/my/tradeoffers/',
          target: '_blank',
          rel: 'noopener noreferrer',
          text: t('popupLinkTrades'),
        }),
      ]),
    ]);

    const optionsBtn = el('button', {
      type: 'button',
      className: 'btn btn-primary',
      text: t('openSettings'),
      on: {
        click: () => {
          void webext.runtime.openOptionsPage();
          window.close();
        },
      },
    });

    root.append(
      header,
      selectCard,
      modulesCard,
      cacheCard,
      linksCard,
      optionsBtn,
      el('div', { className: 'footer-note', text: t('popupPrivacyBadge') }),
    );
  };

  render();
}

void renderPopup();
