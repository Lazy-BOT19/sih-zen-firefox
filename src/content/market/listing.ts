import {
  formatFloatValue,
  getCsfloatMarketUrl,
  getSkinportItemUrl,
  getWearTierFromFloat,
  parseStickersFromDescriptions,
} from '../../shared/cs2-parser';
import {
  formatCurrency,
  fromMinorUnits,
  parseSteamPrice,
  resolveSteamCurrencyCode,
  toMinorUnits,
} from '../../shared/currency';
import { getActiveLanguage, t } from '../../shared/i18n';
import { calculateSellerReceivesFromBuyerPays } from '../../shared/steam-fees';
import { onSettingsChanged } from '../../shared/storage';
import type { ExtensionSettings, PageContextData, ResolvedCurrencyCode } from '../../shared/types';
import { callBridge } from '../common/bridge-client';
import { debounce, el, showToast } from '../common/dom';
import { bgGetFloat, bgGetPrices } from '../common/messenger';

interface BridgeMarketListing {
  listingId: string;
  assetId: string;
  appId: number;
  contextId: string;
  priceCents: number | null;
  feeCents: number | null;
  inspectLink: string | null;
  marketHashName: string;
  stickers: Array<{ type?: string; value: string }>;
}

interface MarketListingsResponse {
  listings: BridgeMarketListing[];
  pageSize: number;
}

export async function initMarketListingPage(
  settings: ExtensionSettings,
  pageCtx: PageContextData,
): Promise<void> {
  const match = window.location.pathname.match(/^\/market\/listings\/(\d+)\/([^/?#]+)/);
  if (!match) return;

  const appId = Number.parseInt(match[1], 10);
  const marketHashName = decodeURIComponent(match[2]);
  let activeSettings = settings;
  const resolveCurrency = (): ResolvedCurrencyCode =>
    activeSettings.currency !== 'AUTO'
      ? activeSettings.currency
      : resolveSteamCurrencyCode(pageCtx.walletCurrencyId, 'EUR');
  let currency: ResolvedCurrencyCode = resolveCurrency();
  const lang = getActiveLanguage();

  const anchor =
    document.getElementById('largeiteminfo') ??
    document.getElementById('market_commodity_order_spread') ??
    document.getElementById('searchResultsRows');
  if (!anchor || !anchor.parentElement) return;

  const bar = el('div', { id: 'sihz-market-bar', className: 'sihz-panel' });
  const statSteamLowest = el('div', { className: 'sihz-stat-value', text: '—' });
  const statSteamNet = el('div', { className: 'sihz-stat-value is-accent', text: '—' });
  const statCompareLabel = el('div', {
    className: 'sihz-stat-label',
    text: activeSettings.priceSource === 'csfloat' ? t('detailCsfloatLowest') : t('detailSkinportMin'),
  });
  const statCompare = el('div', { className: 'sihz-stat-value', text: '—' });
  const statArbitrageLabel = el('div', {
    className: 'sihz-stat-label',
    text: activeSettings.priceSource === 'csfloat' ? t('marketArbitrageCsfloat') : t('marketArbitrage'),
  });
  const statArbitrage = el('div', { className: 'sihz-stat-value', text: '—' });

  const perPageSelect = el('select', { className: 'sihz-select' }, [
    el('option', { value: '10', text: '10' }),
    el('option', { value: '25', text: '25' }),
    el('option', { value: '50', text: '50' }),
    el('option', { value: '100', text: '100' }),
  ]);

  const sortSelect = el('select', { className: 'sihz-select' }, [
    el('option', { value: 'default', text: t('marketSortDefault') }),
    el('option', { value: 'price_asc', text: t('marketSortPriceAsc') }),
    el('option', { value: 'float_asc', text: t('marketSortFloatAsc') }),
  ]);

  const fetchAllBtn = el('button', {
    type: 'button',
    className: 'sihz-btn sihz-btn-primary',
    text: t('marketFetchAllFloats'),
  });

  bar.append(
    el('div', { className: 'sihz-panel-header' }, [
      el('div', { className: 'sihz-brand' }, [
        el('span', { className: 'sihz-brand-dot' }),
        document.createTextNode(t('marketCompTitle')),
      ]),
      el('div', { className: 'sihz-controls-row', style: { marginTop: '0' } }, [
        el('a', {
          className: 'sihz-btn',
          href: getSkinportItemUrl(marketHashName, appId),
          target: '_blank',
          rel: 'noopener noreferrer',
          text: t('detailOpenSkinport'),
        }),
        appId === 730
          ? el('a', {
              className: 'sihz-btn',
              href: getCsfloatMarketUrl(marketHashName),
              target: '_blank',
              rel: 'noopener noreferrer',
              text: t('detailOpenCsfloat'),
            })
          : null,
      ]),
    ]),
    el('div', { className: 'sihz-stats-grid' }, [
      el('div', { className: 'sihz-stat-card' }, [
        el('div', { className: 'sihz-stat-label', text: t('detailSteamLowest') }),
        statSteamLowest,
      ]),
      el('div', { className: 'sihz-stat-card' }, [
        el('div', { className: 'sihz-stat-label', text: t('detailSteamNet') }),
        statSteamNet,
      ]),
      el('div', { className: 'sihz-stat-card' }, [
        statCompareLabel,
        statCompare,
      ]),
      el('div', { className: 'sihz-stat-card' }, [
        statArbitrageLabel,
        statArbitrage,
      ]),
    ]),
    el('div', { className: 'sihz-controls-row' }, [
      el('span', { className: 'sihz-kv-label', text: t('marketPerPage') }),
      perPageSelect,
      el('span', { className: 'sihz-kv-label', text: t('marketSortBy') }),
      sortSelect,
      appId === 730 ? fetchAllBtn : null,
    ]),
  );

  anchor.parentElement.insertBefore(bar, anchor);

  const loadMarketComparison = () => {
    currency = resolveCurrency();
    const useCsfloat = activeSettings.priceSource === 'csfloat' && appId === 730;
    statCompareLabel.textContent = useCsfloat ? t('detailCsfloatLowest') : t('detailSkinportMin');
    statArbitrageLabel.textContent = useCsfloat ? t('marketArbitrageCsfloat') : t('marketArbitrage');
    statCompare.textContent = '—';
    statArbitrage.textContent = '—';
    statArbitrage.className = 'sihz-stat-value';

    void bgGetPrices(currency, [{ appId, marketHashName }], {
      fetchLivePrimary: true,
      fetchLiveSteam: true,
      fetchCsfloat: Boolean(activeSettings.csfloatApiKey.trim()) && appId === 730,
    }).then((map) => {
      const data = map[`${appId}:${marketHashName}`];
      if (!data) return;

      statSteamLowest.textContent = formatCurrency(data.steamLowest, currency, lang);
      const comparePrice = useCsfloat ? data.csfloatLowest : data.skinportMin;
      statCompare.textContent = formatCurrency(comparePrice, currency, lang);

      if (data.steamLowest !== null) {
        const bd = calculateSellerReceivesFromBuyerPays(
          toMinorUnits(data.steamLowest, currency),
          activeSettings.publisherFeePercent / 100,
          activeSettings.steamFeePercent / 100,
        );
        const net = fromMinorUnits(bd.sellerReceives, currency);
        statSteamNet.textContent = formatCurrency(net, currency, lang);

        if (comparePrice !== null && net > 0) {
          const diffPct = ((comparePrice - net) / net) * 100;
          const sign = diffPct >= 0 ? '+' : '';
          statArbitrage.textContent = `${sign}${diffPct.toFixed(1)}%`;
          statArbitrage.className = `sihz-stat-value ${diffPct < 0 ? 'is-green' : 'is-red'}`;
        }
      }
    });
  };

  loadMarketComparison();
  onSettingsChanged((next) => {
    activeSettings = next;
    loadMarketComparison();
  });

  const listingFloatValues = new Map<string, number>();
  const listingByRowId = new Map<string, BridgeMarketListing>();

  const decorateRows = async () => {
    const rowsContainer = document.getElementById('searchResultsRows');
    if (!rowsContainer) return;

    let res: MarketListingsResponse;
    try {
      res = await callBridge<MarketListingsResponse>('GET_MARKET_LISTINGS');
    } catch {
      return;
    }

    perPageSelect.value = String(res.pageSize || 10);
    listingByRowId.clear();

    for (const listing of res.listings) {
      const row = document.getElementById(`listing_${listing.listingId}`);
      if (!row) continue;
      listingByRowId.set(listing.listingId, listing);

      const nameBlock = row.querySelector<HTMLElement>('.market_listing_item_name_block');
      if (!nameBlock || nameBlock.querySelector('.sihz-listing-float-row')) continue;

      const extraRow = el('div', { className: 'sihz-listing-float-row' });

      if (appId === 730 && listing.inspectLink) {
        const inspectLink = listing.inspectLink;
        const floatOut = el('span', { className: 'sihz-pill', style: { display: 'none' } });
        const floatBtn = el('button', {
          type: 'button',
          className: 'sihz-btn',
          text: t('marketFloatBtn'),
          on: {
            click: async () => {
              floatBtn.disabled = true;
              const fRes = await bgGetFloat(inspectLink);
              floatBtn.disabled = false;
              if (fRes.ok && fRes.data) {
                listingFloatValues.set(listing.listingId, fRes.data.floatValue);
                const tier = getWearTierFromFloat(fRes.data.floatValue);
                floatOut.style.display = 'inline-flex';
                floatOut.textContent = `${formatFloatValue(fRes.data.floatValue)} (${tier.code})${fRes.data.paintSeed !== null ? ` #${fRes.data.paintSeed}` : ''}`;
              } else {
                const msg =
                  fRes.error === 'rate_limited'
                    ? t('detailFloatRateLimited')
                    : fRes.error === 'server_required'
                      ? t('detailFloatServerRequired')
                      : t('detailFloatError');
                showToast(msg, 'warn', 4500);
              }
            },
          },
        });

        const copyBtn = el('button', {
          type: 'button',
          className: 'sihz-btn',
          text: t('detailCopyInspect'),
          on: {
            click: async () => {
              await navigator.clipboard.writeText(inspectLink).catch(() => undefined);
              showToast(t('copied'), 'success');
            },
          },
        });

        extraRow.append(floatBtn, copyBtn, floatOut);
      }

      if (appId === 730 && settings.showStickerValues) {
        const stickers = parseStickersFromDescriptions(listing.stickers);
        for (const st of stickers.slice(0, 5)) {
          extraRow.appendChild(
            el('span', { className: 'sihz-pill sihz-pill-warn', text: st.name.replace(/^(Sticker|Charm) \| /, '') }),
          );
        }
      }

      if (extraRow.childNodes.length > 0) {
        nameBlock.appendChild(extraRow);
      }
    }
  };

  const applySort = () => {
    const container = document.getElementById('searchResultsRows');
    if (!container) return;
    const mode = sortSelect.value;
    if (mode === 'default') return;

    const rows = Array.from(container.querySelectorAll<HTMLElement>('.market_listing_row'));
    rows.sort((a, b) => {
      const idA = a.id.replace('listing_', '');
      const idB = b.id.replace('listing_', '');
      if (mode === 'float_asc') {
        const fA = listingFloatValues.get(idA) ?? Number.POSITIVE_INFINITY;
        const fB = listingFloatValues.get(idB) ?? Number.POSITIVE_INFINITY;
        return fA - fB;
      }
      const pA = parseSteamPrice(a.querySelector('.market_listing_price_with_fee')?.textContent) ?? Number.POSITIVE_INFINITY;
      const pB = parseSteamPrice(b.querySelector('.market_listing_price_with_fee')?.textContent) ?? Number.POSITIVE_INFINITY;
      return pA - pB;
    });
    for (const r of rows) container.appendChild(r);
  };

  perPageSelect.addEventListener('change', async () => {
    const size = Number.parseInt(perPageSelect.value, 10) || 10;
    await callBridge('SET_LISTINGS_PAGE_SIZE', { pageSize: size });
    window.setTimeout(() => void decorateRows(), 600);
  });

  sortSelect.addEventListener('change', applySort);

  fetchAllBtn.addEventListener('click', async () => {
    fetchAllBtn.disabled = true;
    for (const [listingId, listing] of listingByRowId.entries()) {
      if (!listing.inspectLink || listingFloatValues.has(listingId)) continue;
      const row = document.getElementById(`listing_${listingId}`);
      const out = row?.querySelector<HTMLElement>('.sihz-listing-float-row .sihz-pill');
      const fRes = await bgGetFloat(listing.inspectLink);
      if (fRes.ok && fRes.data) {
        listingFloatValues.set(listingId, fRes.data.floatValue);
        if (out) {
          const tier = getWearTierFromFloat(fRes.data.floatValue);
          out.style.display = 'inline-flex';
          out.textContent = `${formatFloatValue(fRes.data.floatValue)} (${tier.code})`;
        }
      } else if (fRes.error === 'server_required' || fRes.error === 'rate_limited') {
        showToast(
          fRes.error === 'rate_limited'
            ? t('detailFloatRateLimited')
            : t('detailFloatServerRequired'),
          'warn',
          5000,
        );
        break;
      }
      await new Promise((resolve) => window.setTimeout(resolve, 400));
    }
    fetchAllBtn.disabled = false;
    if (sortSelect.value === 'float_asc') applySort();
  });

  const rowsRoot = document.getElementById('searchResultsRows');
  if (rowsRoot) {
    const observer = new MutationObserver(debounce(() => void decorateRows(), 250));
    observer.observe(rowsRoot, { childList: true });
  }

  void decorateRows();
}
