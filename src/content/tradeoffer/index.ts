import { extractWearTier } from '../../shared/cs2-parser';
import { formatCurrency, resolveSteamCurrencyCode } from '../../shared/currency';
import { getActiveLanguage, resolveLanguage, setActiveLanguage, t } from '../../shared/i18n';
import { onSettingsChanged } from '../../shared/storage';
import type {
  ItemPriceData,
  PageContextData,
  ResolvedCurrencyCode,
  SteamInventoryItem,
} from '../../shared/types';
import { webext } from '../../shared/webext';
import { callBridge } from '../common/bridge-client';
import { debounce, el, showToast } from '../common/dom';
import { bgGetPrices, bgGetSettings } from '../common/messenger';

interface TradeOfferBridgeState {
  youSteamId: string | null;
  themSteamId: string | null;
  meSlotKeys: string[];
  themSlotKeys: string[];
  youAssets: Record<string, SteamInventoryItem>;
  themAssets: Record<string, SteamInventoryItem>;
}

async function initTradeOffer(): Promise<void> {
  let settings = await bgGetSettings();
  if (!settings.enableTradeEvaluator) return;

  setActiveLanguage(resolveLanguage(settings.language, webext.i18n.getUILanguage()));

  let pageCtx: PageContextData;
  try {
    pageCtx = await callBridge<PageContextData>('GET_PAGE_CONTEXT');
  } catch {
    return;
  }

  const resolveCurrency = (): ResolvedCurrencyCode =>
    settings.currency !== 'AUTO'
      ? settings.currency
      : resolveSteamCurrencyCode(pageCtx.walletCurrencyId, 'EUR');
  let currency: ResolvedCurrencyCode = resolveCurrency();
  const lang = getActiveLanguage();

  const mountTarget = document.querySelector('.trade_area') ?? document.getElementById('mainContents');
  if (!mountTarget || !mountTarget.parentElement) return;

  const giveValEl = el('div', { className: 'sihz-stat-value', text: formatCurrency(0, currency, lang) });
  const giveSubEl = el('div', { className: 'sihz-stat-sub', text: t('itemsCount', { count: 0 }) });
  const getValEl = el('div', { className: 'sihz-stat-value', text: formatCurrency(0, currency, lang) });
  const getSubEl = el('div', { className: 'sihz-stat-sub', text: t('itemsCount', { count: 0 }) });
  const diffValEl = el('div', { className: 'sihz-stat-value is-accent', text: formatCurrency(0, currency, lang) });
  const diffSubEl = el('div', { className: 'sihz-stat-sub', text: '0.0%' });
  const alertBox = el('div', { style: { display: 'none' } });

  const addNext10Btn = el('button', {
    type: 'button',
    className: 'sihz-btn',
    text: t('tradeAddNext10'),
  });
  const addDupBtn = el('button', {
    type: 'button',
    className: 'sihz-btn',
    text: t('tradeAddDuplicates'),
  });
  const refreshBtn = el('button', {
    type: 'button',
    className: 'sihz-btn',
    text: t('refresh'),
  });

  const currencyPill = el('span', { className: 'sihz-pill', text: currency });

  const panel = el('div', { id: 'sihz-trade-panel', className: 'sihz-panel' }, [
    el('div', { className: 'sihz-panel-header' }, [
      el('div', { className: 'sihz-brand' }, [
        el('span', { className: 'sihz-brand-dot' }),
        document.createTextNode(t('tradeEvalTitle')),
      ]),
      currencyPill,
    ]),
    el('div', { className: 'sihz-stats-grid' }, [
      el('div', { className: 'sihz-stat-card' }, [
        el('div', { className: 'sihz-stat-label', text: t('tradeYouGive') }),
        giveValEl,
        giveSubEl,
      ]),
      el('div', { className: 'sihz-stat-card' }, [
        el('div', { className: 'sihz-stat-label', text: t('tradeYouReceive') }),
        getValEl,
        getSubEl,
      ]),
      el('div', { className: 'sihz-stat-card' }, [
        el('div', { className: 'sihz-stat-label', text: t('tradeNetDiff') }),
        diffValEl,
        diffSubEl,
      ]),
    ]),
    el('div', { className: 'sihz-controls-row' }, [refreshBtn, addNext10Btn, addDupBtn]),
    alertBox,
  ]);

  mountTarget.parentElement.insertBefore(panel, mountTarget);

  const priceMap = new Map<string, ItemPriceData>();
  let lastState: TradeOfferBridgeState | null = null;

  const evaluateAndDecorate = async () => {
    let state: TradeOfferBridgeState;
    try {
      state = await callBridge<TradeOfferBridgeState>('GET_TRADE_OFFER_STATE');
    } catch {
      return;
    }
    lastState = state;

    const allItems = [...Object.values(state.youAssets), ...Object.values(state.themAssets)];
    const uniqueQueries = new Map<string, { appId: number; marketHashName: string }>();
    for (const item of allItems) {
      if (!item.market_hash_name) continue;
      const k = `${item.appid}:${item.market_hash_name}`;
      if (!priceMap.has(k)) {
        uniqueQueries.set(k, { appId: item.appid, marketHashName: item.market_hash_name });
      }
    }

    if (uniqueQueries.size > 0) {
      const fresh = await bgGetPrices(currency, Array.from(uniqueQueries.values()), {
        fetchLivePrimary: false,
      });
      for (const [k, v] of Object.entries(fresh)) priceMap.set(k, v);
    }

    // Actively fetch missing primary prices for items placed inside the trade slots.
    const activeSlotQueries = new Map<string, { appId: number; marketHashName: string }>();
    const collectActiveSlotMissing = (selector: string, assetMap: Record<string, SteamInventoryItem>) => {
      document.querySelectorAll<HTMLElement>(`${selector} .item`).forEach((node) => {
        const key = node.id.replace(/^item/, '');
        const item = assetMap[key];
        if (!item?.market_hash_name) return;
        const pk = `${item.appid}:${item.market_hash_name}`;
        const existing = priceMap.get(pk);
        const missingSelected =
          (settings.priceSource === 'steam' && (!existing || existing.steamLowest === null)) ||
          (settings.priceSource === 'csfloat' &&
            Boolean(settings.csfloatApiKey.trim()) &&
            item.appid === 730 &&
            (!existing || existing.csfloatLowest === null));
        if (missingSelected) {
          activeSlotQueries.set(pk, { appId: item.appid, marketHashName: item.market_hash_name });
        }
      });
    };
    collectActiveSlotMissing('#your_slots', state.youAssets);
    collectActiveSlotMissing('#their_slots', state.themAssets);
    if (activeSlotQueries.size > 0) {
      const liveFresh = await bgGetPrices(currency, Array.from(activeSlotQueries.values()), {
        fetchLivePrimary: true,
      });
      for (const [k, v] of Object.entries(liveFresh)) priceMap.set(k, v);
    }

    const computeSide = (slotSelector: string, assetMap: Record<string, SteamInventoryItem>) => {
      const slotItems = Array.from(document.querySelectorAll<HTMLElement>(`${slotSelector} .item`));
      let count = 0;
      let sum = 0;
      let unpriced = 0;

      for (const elNode of slotItems) {
        const key = elNode.id.replace(/^item/, '');
        const item = assetMap[key];
        if (!item) continue;
        count += 1;
        const p = priceMap.get(`${item.appid}:${item.market_hash_name}`)?.primaryPrice ?? null;
        if (p !== null) sum += p;
        else unpriced += 1;
        decorateTradeTile(elNode, item, p);
      }

      return { count, sum, unpriced };
    };

    const decorateTradeTile = (node: HTMLElement, item: SteamInventoryItem, price: number | null) => {
      node.classList.add('sihz-has-overlay');
      node.querySelectorAll('.sihz-tile-price, .sihz-tile-wear').forEach((n) => n.remove());
      if (price !== null) {
        node.appendChild(
          el('div', {
            className: 'sihz-tile-price',
            text: formatCurrency(price, currency, lang),
          }),
        );
      }
      if (item.appid === 730) {
        const wear = extractWearTier(item.market_hash_name);
        if (wear) {
          node.appendChild(
            el('div', {
              className: 'sihz-tile-wear',
              text: wear.code,
              style: { backgroundColor: wear.color },
            }),
          );
        }
      }
    };

    const give = computeSide('#your_slots', state.youAssets);
    const receive = computeSide('#their_slots', state.themAssets);

    // Also decorate visible inventory tiles
    document.querySelectorAll<HTMLElement>('#inventories .item').forEach((node) => {
      const key = node.id.replace(/^item/, '');
      const item = state.youAssets[key] ?? state.themAssets[key];
      if (!item) return;
      const p = priceMap.get(`${item.appid}:${item.market_hash_name}`)?.primaryPrice ?? null;
      decorateTradeTile(node, item, p);
    });

    const net = receive.sum - give.sum;
    const pct = give.sum > 0 ? (net / give.sum) * 100 : 0;

    giveValEl.textContent = formatCurrency(give.sum, currency, lang);
    giveSubEl.textContent =
      t('itemsCount', { count: give.count }) +
      (give.unpriced > 0 ? ` · ${t('tradeUnpricedNote', { count: give.unpriced })}` : '');

    getValEl.textContent = formatCurrency(receive.sum, currency, lang);
    getSubEl.textContent =
      t('itemsCount', { count: receive.count }) +
      (receive.unpriced > 0 ? ` · ${t('tradeUnpricedNote', { count: receive.unpriced })}` : '');

    const sign = net > 0 ? '+' : '';
    diffValEl.textContent = `${sign}${formatCurrency(net, currency, lang)}`;
    diffValEl.className = `sihz-stat-value ${net > 0 ? 'is-green' : net < 0 ? 'is-red' : 'is-accent'}`;
    diffSubEl.textContent = `${sign}${pct.toFixed(1)}%`;

    // Anti-scam warnings
    if (settings.enableAntiScam && give.count > 0 && receive.count === 0 && settings.warnOnEmptyReceive) {
      alertBox.style.display = 'block';
      alertBox.className = 'sihz-alert sihz-alert-danger';
      alertBox.textContent = t('tradeWarnEmptyReceive');
    } else if (
      settings.enableAntiScam &&
      give.sum > 0 &&
      net < 0 &&
      Math.abs(pct) >= settings.tradeImbalanceWarningPercent
    ) {
      alertBox.style.display = 'block';
      alertBox.className = 'sihz-alert sihz-alert-danger';
      alertBox.textContent = t('tradeWarnImbalance', { percent: Math.abs(pct).toFixed(1) });
    } else {
      alertBox.style.display = 'none';
    }
  };

  refreshBtn.addEventListener('click', () => void evaluateAndDecorate());

  addNext10Btn.addEventListener('click', async () => {
    const visibleItems = Array.from(
      document.querySelectorAll<HTMLElement>('#inventories .inventory_ctn:not([style*="display: none"]) .itemHolder:not([style*="display: none"]) .item'),
    )
      .slice(0, 10)
      .map((n) => n.id)
      .filter(Boolean);
    if (visibleItems.length === 0) return;
    const res = await callBridge<{ added: number }>('ADD_ITEMS_TO_TRADE', { domIds: visibleItems });
    showToast(t('tradeAddedToast', { count: res.added }), 'success');
    window.setTimeout(() => void evaluateAndDecorate(), 250);
  });

  addDupBtn.addEventListener('click', async () => {
    if (!lastState) return;
    const seen = new Set<string>();
    const dupDomIds: string[] = [];
    document
      .querySelectorAll<HTMLElement>('#inventories .inventory_ctn:not([style*="display: none"]) .itemHolder .item')
      .forEach((n) => {
        const key = n.id.replace(/^item/, '');
        const item = lastState?.youAssets[key];
        if (!item) return;
        if (seen.has(item.market_hash_name)) dupDomIds.push(n.id);
        else seen.add(item.market_hash_name);
      });
    if (dupDomIds.length === 0) return;
    const res = await callBridge<{ added: number }>('ADD_ITEMS_TO_TRADE', { domIds: dupDomIds.slice(0, 50) });
    showToast(t('tradeAddedToast', { count: res.added }), 'success');
    window.setTimeout(() => void evaluateAndDecorate(), 250);
  });

  const debouncedEval = debounce(() => void evaluateAndDecorate(), 220);
  const observer = new MutationObserver(debouncedEval);
  const yourSlots = document.getElementById('your_slots');
  const theirSlots = document.getElementById('their_slots');
  const invRoot = document.getElementById('inventories');
  if (yourSlots) observer.observe(yourSlots, { childList: true, subtree: true });
  if (theirSlots) observer.observe(theirSlots, { childList: true, subtree: true });
  if (invRoot) observer.observe(invRoot, { childList: true, subtree: true });

  onSettingsChanged((next) => {
    const prevCurrency = currency;
    const prevSource = settings.priceSource;
    const prevKey = settings.csfloatApiKey;
    settings = next;
    currency = resolveCurrency();
    currencyPill.textContent = currency;
    if (prevCurrency !== currency || prevSource !== settings.priceSource || prevKey !== settings.csfloatApiKey) {
      priceMap.clear();
      void evaluateAndDecorate();
    }
  });

  window.setTimeout(() => void evaluateAndDecorate(), 500);
}

void initTradeOffer();
