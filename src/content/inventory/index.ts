import { SKINPORT_SUPPORTED_APPS } from '../../shared/constants';
import { parseStickersFromDescriptions } from '../../shared/cs2-parser';
import { formatCurrency, resolveSteamCurrencyCode } from '../../shared/currency';
import { getActiveLanguage, resolveLanguage, setActiveLanguage, t } from '../../shared/i18n';
import { onSettingsChanged } from '../../shared/storage';
import type {
  ExtensionSettings,
  FloatInspectData,
  ItemPriceData,
  PageContextData,
  ResolvedCurrencyCode,
  SteamInventoryItem,
} from '../../shared/types';
import { webext } from '../../shared/webext';
import { callBridge } from '../common/bridge-client';
import { debounce, el, showToast } from '../common/dom';
import { bgGetPrices, bgGetSettings } from '../common/messenger';
import { openBulkSellModal, submitSellItem } from './bulk-sell';
import {
  decorateInventoryTile,
  priceKey,
  renderDetailPanel,
  type ItemOverlayContext,
} from './item-overlay';

interface InventoryStateResponse {
  ready: boolean;
  appId: number;
  contextId: string;
  ownerSteamId: string | null;
  loadedCount: number;
  totalCount: number;
  fullyLoaded: boolean;
  items: SteamInventoryItem[];
}

type SortMode = 'default' | 'price_desc' | 'price_asc' | 'name_asc' | 'tradable';

async function initInventory(): Promise<void> {
  let settings: ExtensionSettings = await bgGetSettings();
  if (!settings.enableInventory) return;

  setActiveLanguage(resolveLanguage(settings.language, webext.i18n.getUILanguage()));

  let pageCtx: PageContextData;
  try {
    pageCtx = await callBridge<PageContextData>('GET_PAGE_CONTEXT');
  } catch {
    return;
  }

  const resolveCurrency = (): ResolvedCurrencyCode => {
    if (settings.currency !== 'AUTO') return settings.currency;
    return resolveSteamCurrencyCode(pageCtx.walletCurrencyId, 'EUR');
  };

  let currency = resolveCurrency();
  const priceMap = new Map<string, ItemPriceData>();
  const floatCache = new Map<string, FloatInspectData>();
  const selectedAssetIds = new Set<string>();
  const itemsByAssetId = new Map<string, SteamInventoryItem>();
  let currentItems: SteamInventoryItem[] = [];
  let currentAppId = 0;
  let ownerSteamId: string | null = pageCtx.profileSteamId ?? pageCtx.steamId;
  let totalCount = 0;
  let stackingEnabled = settings.enableStacking && settings.defaultStackDuplicates;
  let multiSelectEnabled = false;
  let sortMode: SortMode = 'default';
  let searchQuery = '';
  let filterMarketable = false;
  let filterTradable = false;
  let filterStickers = false;
  let lastSelectedAssetId: string | null = null;
  let pricingBusy = false;
  let pricingGeneration = 0;

  let isOwnInventory =
    Boolean(pageCtx.viewingOwnProfile) ||
    (Boolean(pageCtx.steamId) &&
      (pageCtx.steamId === (pageCtx.inventoryOwnerSteamId ?? pageCtx.profileSteamId) ||
        window.location.pathname.startsWith('/my/')));

  const mountTarget =
    document.getElementById('inventories') ??
    document.querySelector('.inventory_page_left');
  if (!mountTarget || !mountTarget.parentElement) return;

  // Build Toolbar DOM
  const toolbar = el('div', { id: 'sihz-inventory-toolbar', className: 'sihz-panel' });
  const statTotalVal = el('div', { className: 'sihz-stat-value is-accent', text: '—' });
  const statSelectedVal = el('div', { className: 'sihz-stat-value', text: formatCurrency(0, currency, getActiveLanguage()) });
  const statLoadedVal = el('div', { className: 'sihz-stat-value', text: '0' });
  const statSourceVal = el('div', { className: 'sihz-stat-value', style: { fontSize: '13px' } });
  const statusLine = el('div', { className: 'sihz-stat-sub' });
  const progressFill = el('div', { className: 'sihz-progress-fill', style: { width: '0%' } });
  const progressBar = el('div', { className: 'sihz-progress', style: { display: 'none' } }, [progressFill]);

  const loadAllBtn = el('button', {
    type: 'button',
    className: 'sihz-btn sihz-btn-primary',
    text: t('invLoadAllAndPrice'),
  });
  const stackBtn = el('button', {
    type: 'button',
    className: `sihz-btn${stackingEnabled ? ' is-active' : ''}`,
    text: t('invStackDuplicates'),
  });
  const multiSelectBtn = el('button', {
    type: 'button',
    className: 'sihz-btn',
    text: t('invMultiSelect'),
  });
  const selectVisibleBtn = el('button', {
    type: 'button',
    className: 'sihz-btn',
    text: t('invSelectVisible'),
  });
  const selectDupBtn = el('button', {
    type: 'button',
    className: 'sihz-btn',
    text: t('invSelectDuplicates'),
  });
  const clearSelBtn = el('button', {
    type: 'button',
    className: 'sihz-btn',
    text: t('invClearSelection'),
  });
  const bulkSellBtn = el('button', {
    type: 'button',
    className: 'sihz-btn sihz-btn-primary',
    text: t('invBulkSell', { count: 0 }),
    disabled: true,
  });

  const searchInput = el('input', {
    type: 'search',
    className: 'sihz-input sihz-input-search',
    placeholder: t('invSearchPlaceholder'),
  });
  const sortSelect = el('select', { className: 'sihz-select' }, [
    el('option', { value: 'default', text: t('invSortDefault') }),
    el('option', { value: 'price_desc', text: t('invSortPriceDesc') }),
    el('option', { value: 'price_asc', text: t('invSortPriceAsc') }),
    el('option', { value: 'name_asc', text: t('invSortNameAsc') }),
    el('option', { value: 'tradable', text: t('invSortTradable') }),
  ]);
  const marketFilterBtn = el('button', {
    type: 'button',
    className: 'sihz-btn',
    text: t('invMarketableOnly'),
  });
  const tradeFilterBtn = el('button', {
    type: 'button',
    className: 'sihz-btn',
    text: t('invTradableOnly'),
  });
  const stickerFilterBtn = el('button', {
    type: 'button',
    className: 'sihz-btn',
    text: t('invWithStickers'),
  });

  const sourceLabel = () =>
    settings.priceSource === 'steam'
      ? t('sourceSteam')
      : settings.priceSource === 'csfloat'
        ? t('sourceCsfloat')
        : t('sourceSkinport');

  statSourceVal.textContent = sourceLabel();

  const currencyPill = el('span', { className: 'sihz-pill', text: currency });

  const sellActionRow = el('div', { className: 'sihz-controls-row' }, [
    loadAllBtn,
    settings.enableStacking ? stackBtn : null,
    multiSelectBtn,
    selectVisibleBtn,
    selectDupBtn,
    clearSelBtn,
    bulkSellBtn,
  ]);

  const syncSellButtonsVisibility = () => {
    const show = isOwnInventory && settings.enableQuickSell;
    for (const btn of [multiSelectBtn, selectVisibleBtn, selectDupBtn, clearSelBtn, bulkSellBtn]) {
      btn.style.display = show ? 'inline-flex' : 'none';
    }
  };
  syncSellButtonsVisibility();

  toolbar.append(
    el('div', { className: 'sihz-panel-header' }, [
      el('div', { className: 'sihz-brand' }, [
        el('span', { className: 'sihz-brand-dot' }),
        document.createTextNode(`${t('appName')} — ${t('invTotalValue')}`),
      ]),
      currencyPill,
    ]),
    el('div', { className: 'sihz-stats-grid' }, [
      el('div', { className: 'sihz-stat-card' }, [
        el('div', { className: 'sihz-stat-label', text: t('invTotalValue') }),
        statTotalVal,
      ]),
      el('div', { className: 'sihz-stat-card' }, [
        el('div', { className: 'sihz-stat-label', text: t('invSelectedValue') }),
        statSelectedVal,
      ]),
      el('div', { className: 'sihz-stat-card' }, [
        el('div', { className: 'sihz-stat-label', text: t('invLoaded') }),
        statLoadedVal,
      ]),
      el('div', { className: 'sihz-stat-card' }, [
        el('div', { className: 'sihz-stat-label', text: t('invPriceSource') }),
        statSourceVal,
      ]),
    ]),
    sellActionRow,
    el('div', { className: 'sihz-controls-row' }, [
      searchInput,
      sortSelect,
      marketFilterBtn,
      tradeFilterBtn,
      stickerFilterBtn,
    ]),
    progressBar,
    statusLine,
  );

  mountTarget.parentElement.insertBefore(toolbar, mountTarget);

  function parseAssetIdFromElement(node: HTMLElement): string | null {
    // Steam inventory item DOM id pattern: "<appid>_<contextid>_<assetid>"
    const m = node.id.match(/^\d+_\d+_(\d+)$/);
    return m ? m[1] : null;
  }

  function itemMatchesFilters(item: SteamInventoryItem): boolean {
    if (filterMarketable && !item.marketable) return false;
    if (filterTradable && !item.tradable) return false;
    if (filterStickers && parseStickersFromDescriptions(item.descriptions).length === 0) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const hay = `${item.name} ${item.market_hash_name} ${item.type}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }

  function computeStackCounts(): Map<string, number> {
    const counts = new Map<string, number>();
    if (!stackingEnabled) return counts;
    for (const item of currentItems) {
      if (!itemMatchesFilters(item)) continue;
      counts.set(item.market_hash_name, (counts.get(item.market_hash_name) ?? 0) + 1);
    }
    return counts;
  }

  function buildOverlayCtx(stackCounts: Map<string, number>): ItemOverlayContext {
    return {
      settings,
      currency,
      ownerSteamId,
      isOwnInventory,
      priceMap,
      floatCache,
      stackCounts,
      selectedAssetIds,
      onQuickSell: async (item, buyerCents) => {
        const res = await submitSellItem(item, buyerCents, settings);
        if (res.success) {
          const msg =
            res.needs_mobile_confirmation || res.requires_confirmation
              ? t('detailSellConfirmMobile')
              : t('detailSellSuccess');
          showToast(msg, 'success', 5000);
          selectedAssetIds.delete(item.assetid);
          updateTotals();
        } else {
          showToast(t('detailSellFailed', { message: res.message ?? 'unknown' }), 'error', 5000);
        }
      },
      onOpenCustomSell: (item) => {
        openBulkSellModal([item], priceMap, currency, settings, () => {
          updateTotals();
        });
      },
    };
  }

  function updateTotals(): void {
    const lang = getActiveLanguage();
    let total = 0;
    let priced = 0;
    for (const item of currentItems) {
      const p = priceMap.get(priceKey(item.appid, item.market_hash_name))?.primaryPrice ?? null;
      if (p !== null) {
        total += p;
        priced += 1;
      }
    }

    let selectedSum = 0;
    for (const assetId of selectedAssetIds) {
      const item = itemsByAssetId.get(assetId);
      if (!item) continue;
      const p = priceMap.get(priceKey(item.appid, item.market_hash_name))?.primaryPrice ?? null;
      if (p !== null) selectedSum += p;
    }

    statTotalVal.textContent = currentItems.length > 0 ? formatCurrency(total, currency, lang) : '—';
    statSelectedVal.textContent = `${formatCurrency(selectedSum, currency, lang)} (${selectedAssetIds.size})`;
    statLoadedVal.textContent = `${currentItems.length} / ${totalCount || currentItems.length}`;
    statSourceVal.textContent = sourceLabel();
    bulkSellBtn.textContent = t('invBulkSell', { count: selectedAssetIds.size });
    bulkSellBtn.disabled = selectedAssetIds.size === 0;
    if (currentItems.length > 0 && !pricingBusy) {
      statusLine.textContent = t('invPricedSummary', { priced, total: currentItems.length });
    }
  }

  function decorateAllVisibleTiles(): void {
    const stackCounts = computeStackCounts();
    const ctx = buildOverlayCtx(stackCounts);
    const seenStackNames = new Set<string>();
    const holders = Array.from(document.querySelectorAll<HTMLElement>('.inventory_page:not([style*="display: none"]) .itemHolder, .inventory_page .itemHolder'));

    for (const holder of holders) {
      const itemEl = holder.querySelector<HTMLElement>('.item');
      if (!itemEl) continue;
      const assetId = parseAssetIdFromElement(itemEl);
      if (!assetId) continue;
      const item = itemsByAssetId.get(assetId);
      if (!item) continue;

      const visible = itemMatchesFilters(item);
      if (!visible) {
        holder.classList.add('sihz-hidden-stacked');
        continue;
      }

      if (stackingEnabled) {
        if (seenStackNames.has(item.market_hash_name)) {
          holder.classList.add('sihz-hidden-stacked');
          continue;
        }
        seenStackNames.add(item.market_hash_name);
      }

      holder.classList.remove('sihz-hidden-stacked');
      decorateInventoryTile(itemEl, item, ctx);
    }

    // Apply visual sorting within visible inventory pages
    if (sortMode !== 'default') {
      const activePages = document.querySelectorAll<HTMLElement>('.inventory_page');
      activePages.forEach((page) => {
        if (page.style.display === 'none') return;
        const pageHolders = Array.from(page.querySelectorAll<HTMLElement>(':scope > .itemHolder'));
        if (pageHolders.length < 2) return;
        pageHolders.sort((a, b) => {
          const idA = a.querySelector<HTMLElement>('.item')?.id.match(/^\d+_\d+_(\d+)$/)?.[1];
          const idB = b.querySelector<HTMLElement>('.item')?.id.match(/^\d+_\d+_(\d+)$/)?.[1];
          const itemA = idA ? itemsByAssetId.get(idA) : undefined;
          const itemB = idB ? itemsByAssetId.get(idB) : undefined;
          if (!itemA || !itemB) return 0;

          if (sortMode === 'price_desc' || sortMode === 'price_asc') {
            const pA = priceMap.get(priceKey(itemA.appid, itemA.market_hash_name))?.primaryPrice ?? -1;
            const pB = priceMap.get(priceKey(itemB.appid, itemB.market_hash_name))?.primaryPrice ?? -1;
            return sortMode === 'price_desc' ? pB - pA : pA - pB;
          }
          if (sortMode === 'name_asc') {
            return (itemA.name || itemA.market_hash_name).localeCompare(itemB.name || itemB.market_hash_name);
          }
          if (sortMode === 'tradable') {
            return Number(itemB.tradable) - Number(itemA.tradable);
          }
          return 0;
        });
        for (const h of pageHolders) page.appendChild(h);
      });
    }

    updateTotals();
  }

  async function syncAndPriceInventory(loadAll: boolean): Promise<void> {
    if (pricingBusy && !loadAll) return;
    const myGen = ++pricingGeneration;
    pricingBusy = true;
    loadAllBtn.disabled = true;
    progressBar.style.display = 'block';
    progressFill.style.width = '15%';
    statusLine.textContent = loadAll ? t('invLoadingAll') : t('invPricing');

    try {
      const state = await callBridge<InventoryStateResponse>(
        loadAll ? 'LOAD_FULL_INVENTORY' : 'GET_INVENTORY_STATE',
        undefined,
        60_000,
      );
      if (myGen !== pricingGeneration) return;
      if (!state.ready || state.items.length === 0) {
        return;
      }

      if (state.appId !== currentAppId) {
        selectedAssetIds.clear();
        currentAppId = state.appId;
      }
      ownerSteamId = state.ownerSteamId ?? ownerSteamId;
      if (pageCtx.steamId && ownerSteamId && pageCtx.steamId === ownerSteamId) {
        isOwnInventory = true;
        syncSellButtonsVisibility();
      }
      totalCount = state.totalCount;
      currentItems = state.items;
      itemsByAssetId.clear();
      for (const item of state.items) {
        itemsByAssetId.set(item.assetid, item);
      }

      progressFill.style.width = '35%';
      statusLine.textContent = t('invPricing');

      // Pass 1 (instant): load Skinport bulk + cached Steam/CSFloat prices.
      const uniqueNames = Array.from(new Set(state.items.map((i) => i.market_hash_name).filter(Boolean)));
      const queryItems = uniqueNames.map((n) => ({ appId: state.appId, marketHashName: n }));
      const bulkPrices = await bgGetPrices(currency, queryItems, { fetchLivePrimary: false });
      if (myGen !== pricingGeneration) return;
      for (const [k, v] of Object.entries(bulkPrices)) {
        priceMap.set(k, v);
      }

      progressFill.style.width = '100%';
      decorateAllVisibleTiles();
      updateTotals();

      // Pass 2 (progressive live fetch when user selected Steam/CSFloat or app lacks Skinport bulk).
      const activeSource = settings.priceSource;
      if (activeSource === 'csfloat' && !settings.csfloatApiKey.trim()) {
        // CDN csfloat.json already populated baseline prices in Pass 1; skip per-item API calls.
        return;
      }

      const shouldRunSteamFallback =
        activeSource === 'skinport' && !SKINPORT_SUPPORTED_APPS.has(state.appId);

      if (activeSource === 'steam' || activeSource === 'csfloat' || shouldRunSteamFallback) {
        const effectiveLiveSource = shouldRunSteamFallback ? 'steam' : activeSource;
        const marketableByName = new Map<string, boolean>();
        for (const item of state.items) {
          if (item.market_hash_name && item.marketable) {
            marketableByName.set(item.market_hash_name, true);
          }
        }

        // Prioritize items visible on the active inventory page first.
        const visibleOrder: string[] = [];
        const visibleSet = new Set<string>();
        document
          .querySelectorAll<HTMLElement>('.inventory_page:not([style*="display: none"]) .itemHolder .item')
          .forEach((node) => {
            const aid = parseAssetIdFromElement(node);
            const item = aid ? itemsByAssetId.get(aid) : undefined;
            if (item?.market_hash_name && !visibleSet.has(item.market_hash_name)) {
              visibleSet.add(item.market_hash_name);
              visibleOrder.push(item.market_hash_name);
            }
          });

        const orderedNames = [
          ...visibleOrder,
          ...uniqueNames.filter((n) => !visibleSet.has(n)),
        ];

        const needsLive = orderedNames.filter((name) => {
          if (!marketableByName.get(name)) return false;
          const entry = priceMap.get(priceKey(state.appId, name));
          if (effectiveLiveSource === 'steam') {
            return !entry || entry.steamLowest === null;
          }
          if (effectiveLiveSource === 'csfloat') {
            return state.appId === 730 && (!entry || entry.csfloatLowest === null);
          }
          return false;
        });

        if (needsLive.length > 0) {
          const chunkSize = effectiveLiveSource === 'csfloat' ? 6 : 4;
          const srcLabel = shouldRunSteamFallback ? t('sourceSteam') : sourceLabel();
          let done = 0;

          for (let i = 0; i < needsLive.length; i += chunkSize) {
            if (myGen !== pricingGeneration) return;
            const chunk = needsLive.slice(i, i + chunkSize).map((name) => ({
              appId: state.appId,
              marketHashName: name,
            }));
            statusLine.textContent = t('invPricingProgress', {
              done,
              total: needsLive.length,
              source: srcLabel,
            });
            progressFill.style.width = `${Math.round((done / needsLive.length) * 100)}%`;

            const livePrices = await bgGetPrices(currency, chunk, { fetchLivePrimary: true });
            if (myGen !== pricingGeneration) return;
            for (const [k, v] of Object.entries(livePrices)) {
              priceMap.set(k, v);
            }
            done += chunk.length;
            decorateAllVisibleTiles();
            updateTotals();
          }
        }
      }
    } catch (err) {
      console.warn('[SIH Zen] Inventory sync failed:', err);
    } finally {
      if (myGen === pricingGeneration) {
        pricingBusy = false;
        loadAllBtn.disabled = false;
        window.setTimeout(() => {
          if (myGen === pricingGeneration) {
            progressBar.style.display = 'none';
            progressFill.style.width = '0%';
          }
        }, 400);
        updateTotals();
      }
    }
  }

  function refreshActiveDetailPanel(): void {
    const activePanels = ['iteminfo0', 'iteminfo1']
      .map((id) => document.getElementById(id))
      .filter((p): p is HTMLElement => Boolean(p && p.style.display !== 'none'));
    const selectedEl = document.querySelector<HTMLElement>('.inventory_page .itemHolder .item.activeInfo');
    if (!selectedEl) return;
    const assetId = parseAssetIdFromElement(selectedEl);
    if (!assetId) return;
    const item = itemsByAssetId.get(assetId);
    if (!item) return;

    const targetPanel = activePanels[0];
    if (!targetPanel) return;

    const ctx = buildOverlayCtx(computeStackCounts());
    void renderDetailPanel(targetPanel, item, ctx);
  }

  // Event listeners
  loadAllBtn.addEventListener('click', () => void syncAndPriceInventory(true));

  stackBtn.addEventListener('click', () => {
    stackingEnabled = !stackingEnabled;
    stackBtn.classList.toggle('is-active', stackingEnabled);
    decorateAllVisibleTiles();
  });

  multiSelectBtn.addEventListener('click', () => {
    multiSelectEnabled = !multiSelectEnabled;
    multiSelectBtn.classList.toggle('is-active', multiSelectEnabled);
  });

  selectVisibleBtn.addEventListener('click', () => {
    for (const item of currentItems) {
      if (item.marketable && itemMatchesFilters(item)) {
        selectedAssetIds.add(item.assetid);
      }
    }
    decorateAllVisibleTiles();
  });

  selectDupBtn.addEventListener('click', () => {
    const byName = new Map<string, SteamInventoryItem[]>();
    for (const item of currentItems) {
      if (!item.marketable || !itemMatchesFilters(item)) continue;
      const list = byName.get(item.market_hash_name) ?? [];
      list.push(item);
      byName.set(item.market_hash_name, list);
    }
    for (const list of byName.values()) {
      // Keep one copy, select duplicates
      for (let i = 1; i < list.length; i++) {
        selectedAssetIds.add(list[i].assetid);
      }
    }
    decorateAllVisibleTiles();
  });

  clearSelBtn.addEventListener('click', () => {
    selectedAssetIds.clear();
    decorateAllVisibleTiles();
  });

  bulkSellBtn.addEventListener('click', () => {
    const chosen = Array.from(selectedAssetIds)
      .map((id) => itemsByAssetId.get(id))
      .filter((i): i is SteamInventoryItem => Boolean(i));
    openBulkSellModal(chosen, priceMap, currency, settings, (listedIds) => {
      for (const id of listedIds) selectedAssetIds.delete(id);
      decorateAllVisibleTiles();
    });
  });

  searchInput.addEventListener(
    'input',
    debounce(() => {
      searchQuery = searchInput.value.trim();
      decorateAllVisibleTiles();
    }, 180),
  );

  sortSelect.addEventListener('change', () => {
    sortMode = sortSelect.value as SortMode;
    decorateAllVisibleTiles();
  });

  marketFilterBtn.addEventListener('click', () => {
    filterMarketable = !filterMarketable;
    marketFilterBtn.classList.toggle('is-active', filterMarketable);
    decorateAllVisibleTiles();
  });

  tradeFilterBtn.addEventListener('click', () => {
    filterTradable = !filterTradable;
    tradeFilterBtn.classList.toggle('is-active', filterTradable);
    decorateAllVisibleTiles();
  });

  stickerFilterBtn.addEventListener('click', () => {
    filterStickers = !filterStickers;
    stickerFilterBtn.classList.toggle('is-active', filterStickers);
    decorateAllVisibleTiles();
  });

  // Delegated click handler for multi-select + detail panel refresh
  document.addEventListener('click', (e) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;

    const itemEl = target.closest<HTMLElement>('.inventory_page .itemHolder .item');
    if (itemEl) {
      const assetId = parseAssetIdFromElement(itemEl);
      if (assetId && multiSelectEnabled && isOwnInventory) {
        e.preventDefault();
        e.stopPropagation();
        if (e.shiftKey && lastSelectedAssetId) {
          const allIds = currentItems.map((i) => i.assetid);
          const idxA = allIds.indexOf(lastSelectedAssetId);
          const idxB = allIds.indexOf(assetId);
          if (idxA !== -1 && idxB !== -1) {
            const [lo, hi] = idxA < idxB ? [idxA, idxB] : [idxB, idxA];
            for (let i = lo; i <= hi; i++) selectedAssetIds.add(allIds[i]);
          }
        } else if (selectedAssetIds.has(assetId)) {
          selectedAssetIds.delete(assetId);
        } else {
          selectedAssetIds.add(assetId);
        }
        lastSelectedAssetId = assetId;
        decorateAllVisibleTiles();
        return;
      }

      window.setTimeout(refreshActiveDetailPanel, 80);
      return;
    }

    if (target.closest('.games_list_tab')) {
      pricingGeneration += 1;
      pricingBusy = false;
      window.setTimeout(() => void syncAndPriceInventory(false), 350);
    }
    if (target.closest('#pagebtn_next, #pagebtn_previous')) {
      window.setTimeout(decorateAllVisibleTiles, 120);
    }
  }, true);

  // Observe inventory DOM mutations (initial async load / tab switch)
  const debouncedResync = debounce(() => {
    if (currentItems.length === 0) {
      void syncAndPriceInventory(false);
    } else {
      decorateAllVisibleTiles();
    }
  }, 350);

  const observer = new MutationObserver(debouncedResync);
  observer.observe(mountTarget, { childList: true, subtree: true });

  onSettingsChanged((next) => {
    const prevCurrency = currency;
    const prevSource = settings.priceSource;
    const prevCsfloatKey = settings.csfloatApiKey;
    settings = next;
    currency = resolveCurrency();
    currencyPill.textContent = currency;
    setActiveLanguage(resolveLanguage(next.language, webext.i18n.getUILanguage()));
    statSourceVal.textContent = sourceLabel();
    syncSellButtonsVisibility();

    if (
      prevCurrency !== currency ||
      prevSource !== settings.priceSource ||
      prevCsfloatKey !== settings.csfloatApiKey
    ) {
      pricingGeneration += 1;
      pricingBusy = false;
      priceMap.clear();
      void syncAndPriceInventory(false);
      refreshActiveDetailPanel();
    } else {
      decorateAllVisibleTiles();
    }
  });

  if (settings.autoLoadPrices) {
    window.setTimeout(() => void syncAndPriceInventory(false), 400);
  }
}

void initInventory();
