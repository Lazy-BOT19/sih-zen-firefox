import { formatCurrency, resolveSteamCurrencyCode } from '../../shared/currency';
import { getActiveLanguage, resolveLanguage, setActiveLanguage, t } from '../../shared/i18n';
import type { ResolvedCurrencyCode } from '../../shared/types';
import { webext } from '../../shared/webext';
import { el } from '../common/dom';
import { bgGetPrices, bgGetSettings } from '../common/messenger';

interface OfferItemRef {
  appId: number;
  classId: string;
  instanceId: string;
}

function extractOfferItems(container: Element | null): OfferItemRef[] {
  if (!container) return [];
  const refs: OfferItemRef[] = [];
  container.querySelectorAll<HTMLElement>('.trade_item[data-economy-item]').forEach((node) => {
    const raw = node.dataset.economyItem ?? '';
    // format: "classinfo/<appid>/<classid>/<instanceid>"
    const m = raw.match(/classinfo\/(\d+)\/(\d+)(?:\/(\d+))?/);
    if (m) {
      refs.push({
        appId: Number.parseInt(m[1], 10),
        classId: m[2],
        instanceId: m[3] ?? '0',
      });
    }
  });
  return refs;
}

async function initTradeOffersList(): Promise<void> {
  const settings = await bgGetSettings();
  if (!settings.enableTradeEvaluator) return;

  setActiveLanguage(resolveLanguage(settings.language, webext.i18n.getUILanguage()));
  const currency: ResolvedCurrencyCode = settings.currency !== 'AUTO' ? settings.currency : resolveSteamCurrencyCode(null, 'EUR');
  const lang = getActiveLanguage();

  const offers = Array.from(document.querySelectorAll<HTMLElement>('.tradeoffer'));
  if (offers.length === 0) return;

  for (const offer of offers) {
    if (offer.querySelector('.sihz-trade-badge')) continue;
    const primaryRefs = extractOfferItems(offer.querySelector('.tradeoffer_items.primary'));
    const secondaryRefs = extractOfferItems(offer.querySelector('.tradeoffer_items.secondary'));
    if (primaryRefs.length === 0 && secondaryRefs.length === 0) continue;

    // Extract visible item titles from img alt/title fallback when available
    const readNames = (container: Element | null, appIds: OfferItemRef[]) => {
      const names: Array<{ appId: number; marketHashName: string }> = [];
      if (!container) return names;
      container.querySelectorAll<HTMLElement>('.trade_item').forEach((node, idx) => {
        const img = node.querySelector<HTMLImageElement>('img');
        const label = img?.title || img?.alt || node.getAttribute('title') || '';
        const ref = appIds[idx];
        if (label && ref) {
          names.push({ appId: ref.appId, marketHashName: label });
        }
      });
      return names;
    };

    const primaryNames = readNames(offer.querySelector('.tradeoffer_items.primary'), primaryRefs);
    const secondaryNames = readNames(offer.querySelector('.tradeoffer_items.secondary'), secondaryRefs);

    const badge = el('div', {
      className: 'sihz-trade-badge',
      text: `${t('appName')} · ${t('tradeListBadgeGet')}: ${primaryRefs.length} · ${t('tradeListBadgeGive')}: ${secondaryRefs.length}`,
    });
    const footer = offer.querySelector('.tradeoffer_footer') ?? offer.querySelector('.tradeoffer_items_ctn');
    footer?.appendChild(badge);

    const allQueries = [...primaryNames, ...secondaryNames];
    if (allQueries.length > 0) {
      void bgGetPrices(currency, allQueries, { fetchLiveSteam: false }).then((map) => {
        let getSum = 0;
        let giveSum = 0;
        for (const q of primaryNames) {
          getSum += map[`${q.appId}:${q.marketHashName}`]?.primaryPrice ?? 0;
        }
        for (const q of secondaryNames) {
          giveSum += map[`${q.appId}:${q.marketHashName}`]?.primaryPrice ?? 0;
        }
        if (getSum > 0 || giveSum > 0) {
          const net = getSum - giveSum;
          const sign = net > 0 ? '+' : '';
          badge.textContent = `${t('tradeListBadgeGet')}: ${formatCurrency(getSum, currency, lang)} · ${t('tradeListBadgeGive')}: ${formatCurrency(giveSum, currency, lang)} · ${t('tradeListBadgeNet')}: ${sign}${formatCurrency(net, currency, lang)}`;
        }
      });
    }
  }
}

void initTradeOffersList();
