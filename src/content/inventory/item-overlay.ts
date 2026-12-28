import {
  extractInspectLink,
  extractWearTier,
  formatFloatValue,
  getCsfloatMarketUrl,
  getSkinportItemUrl,
  getSteamMarketUrl,
  getWearTierFromFloat,
  parseStickersFromDescriptions,
  parseTradeLock,
} from '../../shared/cs2-parser';
import { formatCurrency, fromMinorUnits, toMinorUnits } from '../../shared/currency';
import { getActiveLanguage, t } from '../../shared/i18n';
import {
  calculateBuyerPaysFromSellerReceives,
  calculateSellerReceivesFromBuyerPays,
} from '../../shared/steam-fees';
import type {
  ExtensionSettings,
  FloatInspectData,
  ItemPriceData,
  ResolvedCurrencyCode,
  SteamInventoryItem,
} from '../../shared/types';
import { clearNode, el, showToast } from '../common/dom';
import { bgGetFloat, bgGetPrices } from '../common/messenger';

export interface ItemOverlayContext {
  settings: ExtensionSettings;
  currency: ResolvedCurrencyCode;
  ownerSteamId: string | null;
  isOwnInventory: boolean;
  priceMap: Map<string, ItemPriceData>;
  floatCache: Map<string, FloatInspectData>;
  stackCounts: Map<string, number>;
  selectedAssetIds: Set<string>;
  onQuickSell: (item: SteamInventoryItem, buyerPaysCents: number) => Promise<void>;
  onOpenCustomSell: (item: SteamInventoryItem) => void;
}

export function priceKey(appId: number, marketHashName: string): string {
  return `${appId}:${marketHashName}`;
}

export function decorateInventoryTile(
  tile: HTMLElement,
  item: SteamInventoryItem,
  ctx: ItemOverlayContext,
): void {
  tile.classList.add('sihz-has-overlay');

  // Remove old overlay nodes before re-decorating
  tile.querySelectorAll('.sihz-tile-price, .sihz-tile-wear, .sihz-tile-lock, .sihz-tile-stack, .sihz-tile-stickers').forEach((n) => n.remove());

  tile.classList.toggle('sihz-tile-selected', ctx.selectedAssetIds.has(item.assetid));

  const priceData = ctx.priceMap.get(priceKey(item.appid, item.market_hash_name));
  if (priceData && priceData.primaryPrice !== null) {
    const sourceTitle =
      priceData.primarySource === 'csfloat'
        ? t('sourceCsfloat')
        : priceData.primarySource === 'steam'
          ? t('sourceSteam')
          : 'Skinport';
    tile.appendChild(
      el('div', {
        className: 'sihz-tile-price',
        text: formatCurrency(priceData.primaryPrice, ctx.currency, getActiveLanguage()),
        title: sourceTitle,
      }),
    );
  }

  if (item.appid === 730) {
    const wear = extractWearTier(item.market_hash_name);
    if (wear) {
      tile.appendChild(
        el('div', {
          className: 'sihz-tile-wear',
          text: wear.code,
          style: { backgroundColor: wear.color },
        }),
      );
    }

    if (ctx.settings.showStickerValues) {
      const stickers = parseStickersFromDescriptions(item.descriptions);
      if (stickers.length > 0) {
        const dots = stickers.slice(0, 5).map(() => el('span', { className: 'sihz-sticker-dot' }));
        tile.appendChild(el('div', { className: 'sihz-tile-stickers' }, dots));
      }
    }
  }

  if (ctx.settings.showTradeLocks) {
    const lock = parseTradeLock(item.owner_descriptions);
    if (lock.locked) {
      const label = lock.daysRemaining ? t('invLockedDays', { days: lock.daysRemaining }) : '🔒';
      tile.appendChild(
        el('div', {
          className: 'sihz-tile-lock',
          text: `🔒 ${label}`,
          title: lock.rawText ?? '',
        }),
      );
    }
  }

  const stackQty = ctx.stackCounts.get(item.market_hash_name) ?? 1;
  if (stackQty > 1) {
    tile.appendChild(
      el('div', {
        className: 'sihz-tile-stack',
        text: `×${stackQty}`,
      }),
    );
  }
}

export function renderFloatBlock(data: FloatInspectData): HTMLElement {
  const tier = getWearTierFromFloat(data.floatValue);
  const pct = Math.max(0, Math.min(100, data.floatValue * 100));

  const kvChildren: HTMLElement[] = [
    el('span', { className: 'sihz-kv-label', text: t('detailFloatValue') }),
    el('span', {
      className: 'sihz-kv-val is-accent',
      text: `${formatFloatValue(data.floatValue)} (${tier.code})`,
    }),
  ];

  if (data.paintSeed !== null) {
    kvChildren.push(
      el('span', { className: 'sihz-kv-label', text: t('detailPaintSeed') }),
      el('span', { className: 'sihz-kv-val', text: String(data.paintSeed) }),
    );
  }
  if (data.dopplerPhase) {
    kvChildren.push(
      el('span', { className: 'sihz-kv-label', text: t('detailPhase') }),
      el('span', { className: 'sihz-kv-val is-accent', text: data.dopplerPhase }),
    );
  }

  return el('div', { className: 'sihz-float-bar-wrap' }, [
    el('div', { className: 'sihz-kv-grid' }, kvChildren),
    el('div', { className: 'sihz-float-bar' }, [
      el('div', { className: 'sihz-float-marker', style: { left: `${pct}%` } }),
    ]),
  ]);
}

function computeQuickSellBuyerCents(
  priceData: ItemPriceData | undefined,
  ctx: ItemOverlayContext,
): number | null {
  const refPrice = priceData?.steamLowest ?? priceData?.steamMedian ?? priceData?.primaryPrice ?? null;
  if (refPrice === null || refPrice <= 0) return null;

  const refCents = toMinorUnits(refPrice, ctx.currency);
  const minUnit = ctx.currency === 'JPY' ? 1 : 1;
  if (ctx.settings.quickSellMode === 'exact') {
    return Math.max(3, refCents);
  }
  if (ctx.settings.quickSellMode === 'percent') {
    const adjusted = Math.round(refCents * (1 + ctx.settings.quickSellOffsetPercent / 100));
    return Math.max(3, adjusted);
  }
  return Math.max(3, refCents - minUnit);
}

export async function renderDetailPanel(
  panel: HTMLElement,
  item: SteamInventoryItem,
  ctx: ItemOverlayContext,
): Promise<void> {
  // Remove previous detail box in this panel
  panel.querySelector('.sihz-detail-box')?.remove();

  const box = el('div', { className: 'sihz-detail-box' });
  const lang = getActiveLanguage();
  const key = priceKey(item.appid, item.market_hash_name);
  let priceData = ctx.priceMap.get(key);

  const pubFee =
    typeof item.publisherFeePercent === 'number'
      ? item.publisherFeePercent
      : ctx.settings.publisherFeePercent / 100;
  const steamFee = ctx.settings.steamFeePercent / 100;

  // Fetch missing live data for Steam Market and/or CSFloat when selecting an item.
  const hasCsfloatKey = Boolean(ctx.settings.csfloatApiKey.trim());
  const needsSteamLive = item.marketable && (!priceData || priceData.steamLowest === null);
  const needsCsfloatLive =
    item.appid === 730 && hasCsfloatKey && (!priceData || priceData.csfloatLowest === null);

  if (needsSteamLive || needsCsfloatLive) {
    try {
      const fresh = await bgGetPrices(
        ctx.currency,
        [{ appId: item.appid, marketHashName: item.market_hash_name }],
        {
          fetchLivePrimary: true,
          fetchLiveSteam: needsSteamLive,
          fetchCsfloat: needsCsfloatLive,
        },
      );
      if (fresh[key]) {
        priceData = fresh[key];
        ctx.priceMap.set(key, priceData);
      }
    } catch {
      // ignore
    }
  }

  // Price Comparison section
  const steamLowest = priceData?.steamLowest ?? null;
  const steamNet =
    steamLowest !== null
      ? fromMinorUnits(
          calculateSellerReceivesFromBuyerPays(toMinorUnits(steamLowest, ctx.currency), pubFee, steamFee)
            .sellerReceives,
          ctx.currency,
        )
      : null;

  const kvRows: HTMLElement[] = [
    el('span', { className: 'sihz-kv-label', text: t('detailSteamLowest') }),
    el('span', { className: 'sihz-kv-val', text: formatCurrency(steamLowest, ctx.currency, lang) }),
    el('span', { className: 'sihz-kv-label', text: t('detailSteamMedian') }),
    el('span', {
      className: 'sihz-kv-val',
      text: formatCurrency(priceData?.steamMedian ?? null, ctx.currency, lang),
    }),
    el('span', { className: 'sihz-kv-label', text: t('detailSteamNet') }),
    el('span', { className: 'sihz-kv-val is-accent', text: formatCurrency(steamNet, ctx.currency, lang) }),
  ];

  if (priceData?.skinportMin !== null && priceData?.skinportMin !== undefined) {
    kvRows.push(
      el('span', { className: 'sihz-kv-label', text: t('detailSkinportMin') }),
      el('span', {
        className: 'sihz-kv-val',
        text: formatCurrency(priceData.skinportMin, ctx.currency, lang),
      }),
    );
  }
  if (priceData?.skinportSuggested !== null && priceData?.skinportSuggested !== undefined) {
    kvRows.push(
      el('span', { className: 'sihz-kv-label', text: t('detailSkinportSuggested') }),
      el('span', {
        className: 'sihz-kv-val',
        text: formatCurrency(priceData.skinportSuggested, ctx.currency, lang),
      }),
    );
  }
  if (priceData?.csfloatLowest !== null && priceData?.csfloatLowest !== undefined) {
    const converted = formatCurrency(priceData.csfloatLowest, ctx.currency, lang);
    const usdSuffix =
      ctx.currency !== 'USD' &&
      priceData.csfloatLowestUsd !== null &&
      priceData.csfloatLowestUsd !== undefined
        ? ` (${formatCurrency(priceData.csfloatLowestUsd, 'USD', lang)})`
        : '';
    kvRows.push(
      el('span', { className: 'sihz-kv-label', text: t('detailCsfloatLowest') }),
      el('span', {
        className: 'sihz-kv-val',
        text: `${converted}${usdSuffix}`,
      }),
    );
  }
  if (priceData?.steamVolume !== null && priceData?.steamVolume !== undefined) {
    kvRows.push(
      el('span', { className: 'sihz-kv-label', text: t('detailVolume') }),
      el('span', { className: 'sihz-kv-val', text: priceData.steamVolume.toLocaleString() }),
    );
  }

  const externalLinks = el('div', { className: 'sihz-controls-row' }, [
    el('a', {
      className: 'sihz-btn',
      href: getSteamMarketUrl(item.appid, item.market_hash_name),
      target: '_blank',
      rel: 'noopener noreferrer',
      text: t('detailOpenSteam'),
    }),
    el('a', {
      className: 'sihz-btn',
      href: priceData?.skinportUrl ?? getSkinportItemUrl(item.market_hash_name, item.appid),
      target: '_blank',
      rel: 'noopener noreferrer',
      text: t('detailOpenSkinport'),
    }),
    item.appid === 730
      ? el('a', {
          className: 'sihz-btn',
          href: getCsfloatMarketUrl(item.market_hash_name),
          target: '_blank',
          rel: 'noopener noreferrer',
          text: t('detailOpenCsfloat'),
        })
      : null,
  ]);

  box.appendChild(
    el('div', { className: 'sihz-detail-section' }, [
      el('div', { className: 'sihz-detail-heading', text: t('detailPriceComparison') }),
      el('div', { className: 'sihz-kv-grid' }, kvRows),
      externalLinks,
    ]),
  );

  // Quick Sell Section (own marketable items only)
  if (ctx.isOwnInventory && ctx.settings.enableQuickSell && item.marketable) {
    const undercutCents = computeQuickSellBuyerCents(priceData, ctx);
    const exactRef = priceData?.steamLowest ?? priceData?.steamMedian ?? priceData?.primaryPrice ?? null;
    const exactCents = exactRef !== null ? Math.max(3, toMinorUnits(exactRef, ctx.currency)) : null;

    const undercutLabel =
      undercutCents !== null
        ? `${t('detailQuickSellUndercut')} (${formatCurrency(fromMinorUnits(undercutCents, ctx.currency), ctx.currency, lang)})`
        : t('detailQuickSellUndercut');

    const marketLabel =
      exactCents !== null
        ? `${t('detailQuickSellMarket')} (${formatCurrency(fromMinorUnits(exactCents, ctx.currency), ctx.currency, lang)})`
        : t('detailQuickSellMarket');

    const quickSellRow = el('div', { className: 'sihz-controls-row' }, [
      el('button', {
        type: 'button',
        className: 'sihz-btn sihz-btn-primary',
        text: undercutLabel,
        disabled: undercutCents === null,
        on: {
          click: () => {
            if (undercutCents !== null) void ctx.onQuickSell(item, undercutCents);
          },
        },
      }),
      el('button', {
        type: 'button',
        className: 'sihz-btn',
        text: marketLabel,
        disabled: exactCents === null,
        on: {
          click: () => {
            if (exactCents !== null) void ctx.onQuickSell(item, exactCents);
          },
        },
      }),
      el('button', {
        type: 'button',
        className: 'sihz-btn',
        text: t('detailCustomSell'),
        on: { click: () => ctx.onOpenCustomSell(item) },
      }),
    ]);

    if (exactCents !== null) {
      const feeInfo = calculateSellerReceivesFromBuyerPays(exactCents, pubFee, steamFee);
      const verify = calculateBuyerPaysFromSellerReceives(feeInfo.sellerReceives, pubFee, steamFee);
      box.appendChild(
        el('div', { className: 'sihz-detail-section' }, [
          el('div', { className: 'sihz-detail-heading', text: t('detailQuickSellTitle') }),
          quickSellRow,
          el('div', {
            className: 'sihz-stat-sub',
            text: `${t('detailSteamNet')}: ${formatCurrency(fromMinorUnits(verify.sellerReceives, ctx.currency), ctx.currency, lang)}`,
          }),
        ]),
      );
    } else {
      box.appendChild(
        el('div', { className: 'sihz-detail-section' }, [
          el('div', { className: 'sihz-detail-heading', text: t('detailQuickSellTitle') }),
          quickSellRow,
        ]),
      );
    }
  }

  // CS2 Float & Inspect Section
  if (item.appid === 730) {
    const inspectLink = extractInspectLink(
      item.actions,
      item.market_actions,
      ctx.ownerSteamId ?? undefined,
      item.assetid,
    );

    if (inspectLink) {
      const floatContainer = el('div');
      const existingFloat = ctx.floatCache.get(inspectLink);
      if (existingFloat) {
        floatContainer.appendChild(renderFloatBlock(existingFloat));
      }

      const checkBtn = el('button', {
        type: 'button',
        className: 'sihz-btn sihz-btn-primary',
        text: t('detailCheckFloat'),
        on: {
          click: async () => {
            checkBtn.disabled = true;
            checkBtn.textContent = t('detailCheckingFloat');
            const res = await bgGetFloat(inspectLink);
            checkBtn.disabled = false;
            checkBtn.textContent = t('detailCheckFloat');
            clearNode(floatContainer);
            if (res.ok && res.data) {
              ctx.floatCache.set(inspectLink, res.data);
              floatContainer.appendChild(renderFloatBlock(res.data));
            } else {
              const errMsg =
                res.error === 'rate_limited'
                  ? t('detailFloatRateLimited')
                  : res.error === 'server_required'
                    ? t('detailFloatServerRequired')
                    : t('detailFloatError');
              floatContainer.appendChild(
                el('div', { className: 'sihz-alert sihz-alert-warn', text: errMsg }),
              );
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
            try {
              await navigator.clipboard.writeText(inspectLink);
              showToast(t('copied'), 'success');
            } catch {
              showToast(inspectLink, 'info');
            }
          },
        },
      });

      box.appendChild(
        el('div', { className: 'sihz-detail-section' }, [
          el('div', { className: 'sihz-detail-heading', text: t('detailFloatTitle') }),
          el('div', { className: 'sihz-controls-row' }, [checkBtn, copyBtn]),
          floatContainer,
        ]),
      );
    }

    // Applied Stickers & Charms
    if (ctx.settings.showStickerValues) {
      const stickers = parseStickersFromDescriptions(item.descriptions);
      if (stickers.length > 0) {
        const stickerList = el('div', { className: 'sihz-sticker-list' });
        const totalEl = el('div', { className: 'sihz-stat-sub' });
        const stickerQuery = stickers.map((s) => ({ appId: 730, marketHashName: s.name }));

        // Render immediately with names/icons, then fill prices asynchronously.
        const priceSpans: HTMLElement[] = stickers.map((s) => {
          const pSpan = el('span', { className: 'sihz-kv-val', text: '—' });
          stickerList.appendChild(
            el('div', { className: 'sihz-sticker-row' }, [
              s.imageUrl ? el('img', { src: s.imageUrl, alt: s.name }) : null,
              el('span', { style: { flex: '1' }, text: s.name }),
              pSpan,
            ]),
          );
          return pSpan;
        });

        box.appendChild(
          el('div', { className: 'sihz-detail-section' }, [
            el('div', { className: 'sihz-detail-heading', text: t('detailStickersTitle') }),
            stickerList,
            totalEl,
          ]),
        );

        void bgGetPrices(ctx.currency, stickerQuery, { fetchLiveSteam: false }).then((map) => {
          let sum = 0;
          stickers.forEach((s, idx) => {
            const p = map[`730:${s.name}`]?.primaryPrice ?? null;
            if (p !== null) {
              sum += p;
              priceSpans[idx].textContent = formatCurrency(p, ctx.currency, lang);
            }
          });
          if (sum > 0) {
            totalEl.textContent = `${t('detailStickersTotal')}: ${formatCurrency(sum, ctx.currency, lang)}`;
          }
        });
      }
    }
  }

  panel.appendChild(box);
}
