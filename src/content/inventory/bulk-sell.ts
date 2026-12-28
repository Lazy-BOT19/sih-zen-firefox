import { formatCurrency, fromMinorUnits, toMinorUnits } from '../../shared/currency';
import { getActiveLanguage, t } from '../../shared/i18n';
import {
  calculateBuyerPaysFromSellerReceives,
  calculateSellerReceivesFromBuyerPays,
} from '../../shared/steam-fees';
import type {
  ExtensionSettings,
  ItemPriceData,
  ResolvedCurrencyCode,
  SellItemResponse,
  SteamInventoryItem,
} from '../../shared/types';
import { callBridge } from '../common/bridge-client';
import { createModal, el, showToast } from '../common/dom';
import { priceKey } from './item-overlay';

interface BulkRowState {
  item: SteamInventoryItem;
  marketRef: number | null;
  buyerCents: number;
  sellerCents: number;
  pubFee: number;
  steamFee: number;
  buyerInput: HTMLInputElement;
  sellerInput: HTMLInputElement;
  statusCell: HTMLElement;
}

export async function submitSellItem(
  item: SteamInventoryItem,
  buyerPaysCents: number,
  settings: ExtensionSettings,
): Promise<SellItemResponse> {
  const pubFee =
    typeof item.publisherFeePercent === 'number'
      ? item.publisherFeePercent
      : settings.publisherFeePercent / 100;
  const steamFee = settings.steamFeePercent / 100;
  const breakdown = calculateSellerReceivesFromBuyerPays(buyerPaysCents, pubFee, steamFee);
  if (breakdown.sellerReceives <= 0) {
    return { success: false, message: 'Price too low for Steam fees.' };
  }

  return callBridge<SellItemResponse>('SELL_ITEM', {
    appid: item.appid,
    contextid: item.contextid,
    assetid: item.assetid,
    amount: 1,
    sellerReceivesCents: breakdown.sellerReceives,
  });
}

function parseUserAmount(raw: string): number | null {
  const cleaned = raw.replace(/\s+/g, '').replace(',', '.');
  const val = Number.parseFloat(cleaned);
  return Number.isFinite(val) && val >= 0 ? val : null;
}

export function openBulkSellModal(
  items: SteamInventoryItem[],
  priceMap: Map<string, ItemPriceData>,
  currency: ResolvedCurrencyCode,
  settings: ExtensionSettings,
  onFinished?: (listedAssetIds: string[]) => void,
): void {
  const marketable = items.filter((i) => i.marketable);
  if (marketable.length === 0) {
    showToast(t('invNoMarketableSelected'), 'warn');
    return;
  }

  const lang = getActiveLanguage();
  const steamFee = settings.steamFeePercent / 100;
  let aborted = false;
  let running = false;

  const modal = createModal(t('bulkTitle'), () => {
    aborted = true;
  });

  // Preset bar
  const presetSelect = el('select', { className: 'sihz-select' }, [
    el('option', { value: 'undercut', text: t('bulkPresetUndercut') }),
    el('option', { value: 'lowest', text: t('bulkPresetLowest') }),
    el('option', { value: 'median', text: t('bulkPresetMedian') }),
  ]);

  const offsetInput = el('input', {
    type: 'number',
    className: 'sihz-input sihz-input-num',
    value: '0',
    attrs: { step: '1', min: '-50', max: '200' },
  });

  const rows: BulkRowState[] = [];

  const summaryItems = el('span', { className: 'sihz-pill', text: `${t('bulkSummaryItems')}: ${marketable.length}` });
  const summaryBuyer = el('span', { className: 'sihz-pill' });
  const summaryFees = el('span', { className: 'sihz-pill' });
  const summaryNet = el('span', { className: 'sihz-pill sihz-pill-green' });

  const updateSummary = () => {
    let totalBuyer = 0;
    let totalNet = 0;
    for (const r of rows) {
      totalBuyer += r.buyerCents;
      totalNet += r.sellerCents;
    }
    const fees = Math.max(0, totalBuyer - totalNet);
    summaryBuyer.textContent = `${t('bulkSummaryBuyerPays')}: ${formatCurrency(fromMinorUnits(totalBuyer, currency), currency, lang)}`;
    summaryFees.textContent = `${t('bulkSummaryFees')}: ${formatCurrency(fromMinorUnits(fees, currency), currency, lang)}`;
    summaryNet.textContent = `${t('bulkSummaryNet')}: ${formatCurrency(fromMinorUnits(totalNet, currency), currency, lang)}`;
  };

  const applyPreset = () => {
    const preset = presetSelect.value;
    const offsetPct = Number.parseFloat(offsetInput.value) || 0;
    for (const r of rows) {
      const pData = priceMap.get(priceKey(r.item.appid, r.item.market_hash_name));
      let basePrice =
        preset === 'median'
          ? pData?.steamMedian ?? pData?.steamLowest ?? pData?.primaryPrice ?? null
          : pData?.steamLowest ?? pData?.steamMedian ?? pData?.primaryPrice ?? null;
      if (basePrice === null) continue;

      let buyerCents = toMinorUnits(basePrice, currency);
      if (preset === 'undercut') buyerCents -= 1;
      if (offsetPct !== 0) buyerCents = Math.round(buyerCents * (1 + offsetPct / 100));
      buyerCents = Math.max(3, buyerCents);

      const bd = calculateSellerReceivesFromBuyerPays(buyerCents, r.pubFee, r.steamFee);
      r.sellerCents = bd.sellerReceives;
      r.buyerCents = bd.buyerPays > 0 ? bd.buyerPays : buyerCents;
      r.buyerInput.value = fromMinorUnits(r.buyerCents, currency).toFixed(currency === 'JPY' ? 0 : 2);
      r.sellerInput.value = fromMinorUnits(r.sellerCents, currency).toFixed(currency === 'JPY' ? 0 : 2);
    }
    updateSummary();
  };

  const applyBtn = el('button', {
    type: 'button',
    className: 'sihz-btn',
    text: t('bulkPresetApply'),
    on: { click: applyPreset },
  });

  modal.body.appendChild(
    el('div', { className: 'sihz-controls-row', style: { marginBottom: '8px' } }, [
      el('span', { className: 'sihz-kv-label', text: t('bulkPresetLabel') }),
      presetSelect,
      el('span', { className: 'sihz-kv-label', text: t('bulkOffsetPercent') }),
      offsetInput,
      applyBtn,
    ]),
  );

  modal.body.appendChild(
    el('div', { className: 'sihz-alert sihz-alert-warn', text: t('bulkConfirmWarning') }),
  );
  modal.body.appendChild(
    el('div', {
      className: 'sihz-stat-sub',
      style: { marginTop: '6px' },
      text: t('bulkSafetyNotice', { delay: settings.rateLimitMs }),
    }),
  );

  const progressFill = el('div', { className: 'sihz-progress-fill', style: { width: '0%' } });
  const progressBar = el('div', { className: 'sihz-progress', style: { display: 'none' } }, [progressFill]);
  const progressLabel = el('div', { className: 'sihz-stat-sub', style: { marginTop: '4px' } });
  modal.body.appendChild(progressBar);
  modal.body.appendChild(progressLabel);

  const tbody = el('tbody');
  for (const item of marketable) {
    const pData = priceMap.get(priceKey(item.appid, item.market_hash_name));
    const pubFee =
      typeof item.publisherFeePercent === 'number'
        ? item.publisherFeePercent
        : settings.publisherFeePercent / 100;
    const ref = pData?.steamLowest ?? pData?.steamMedian ?? pData?.primaryPrice ?? null;
    const initialBuyer = ref !== null ? Math.max(3, toMinorUnits(ref, currency) - 1) : 0;
    const initialBd = calculateSellerReceivesFromBuyerPays(initialBuyer, pubFee, steamFee);

    const decimals = currency === 'JPY' ? 0 : 2;
    const buyerInput = el('input', {
      type: 'number',
      className: 'sihz-input sihz-input-num',
      value: initialBd.buyerPays > 0 ? fromMinorUnits(initialBd.buyerPays, currency).toFixed(decimals) : '',
      attrs: { step: currency === 'JPY' ? '1' : '0.01', min: '0' },
    });
    const sellerInput = el('input', {
      type: 'number',
      className: 'sihz-input sihz-input-num',
      value: initialBd.sellerReceives > 0 ? fromMinorUnits(initialBd.sellerReceives, currency).toFixed(decimals) : '',
      attrs: { step: currency === 'JPY' ? '1' : '0.01', min: '0' },
    });
    const statusCell = el('span', { className: 'sihz-pill', text: t('bulkStatusPending') });

    const rowState: BulkRowState = {
      item,
      marketRef: ref,
      buyerCents: initialBd.buyerPays,
      sellerCents: initialBd.sellerReceives,
      pubFee,
      steamFee,
      buyerInput,
      sellerInput,
      statusCell,
    };

    buyerInput.addEventListener('input', () => {
      const val = parseUserAmount(buyerInput.value);
      if (val === null) return;
      const bd = calculateSellerReceivesFromBuyerPays(toMinorUnits(val, currency), pubFee, steamFee);
      rowState.buyerCents = toMinorUnits(val, currency);
      rowState.sellerCents = bd.sellerReceives;
      sellerInput.value = fromMinorUnits(bd.sellerReceives, currency).toFixed(decimals);
      updateSummary();
    });

    sellerInput.addEventListener('input', () => {
      const val = parseUserAmount(sellerInput.value);
      if (val === null) return;
      const bd = calculateBuyerPaysFromSellerReceives(toMinorUnits(val, currency), pubFee, steamFee);
      rowState.sellerCents = bd.sellerReceives;
      rowState.buyerCents = bd.buyerPays;
      buyerInput.value = fromMinorUnits(bd.buyerPays, currency).toFixed(decimals);
      updateSummary();
    });

    tbody.appendChild(
      el('tr', {}, [
        el('td', { text: item.name || item.market_hash_name }),
        el('td', { text: formatCurrency(ref, currency, lang) }),
        el('td', {}, [buyerInput]),
        el('td', {}, [sellerInput]),
        el('td', {}, [statusCell]),
      ]),
    );
    rows.push(rowState);
  }

  const table = el('table', { className: 'sihz-table' }, [
    el('thead', {}, [
      el('tr', {}, [
        el('th', { text: t('bulkColItem') }),
        el('th', { text: t('bulkColMarket') }),
        el('th', { text: t('bulkColBuyerPays') }),
        el('th', { text: t('bulkColYouReceive') }),
        el('th', { text: t('bulkColStatus') }),
      ]),
    ]),
    tbody,
  ]);
  modal.body.appendChild(table);

  updateSummary();

  const stopBtn = el('button', {
    type: 'button',
    className: 'sihz-btn sihz-btn-danger',
    text: t('stop'),
    style: { display: 'none' },
    on: {
      click: () => {
        aborted = true;
      },
    },
  });

  const startBtn = el('button', {
    type: 'button',
    className: 'sihz-btn sihz-btn-primary',
    text: t('bulkStartSell', { count: rows.length }),
  });

  const closeBtn = el('button', {
    type: 'button',
    className: 'sihz-btn',
    text: t('close'),
    on: { click: () => modal.close() },
  });

  startBtn.addEventListener('click', async () => {
    if (running) return;
    running = true;
    aborted = false;
    startBtn.disabled = true;
    applyBtn.disabled = true;
    stopBtn.style.display = 'inline-flex';
    progressBar.style.display = 'block';

    const listedIds: string[] = [];
    let okCount = 0;
    let confirmCount = 0;
    let failCount = 0;

    for (let i = 0; i < rows.length; i++) {
      if (aborted) {
        progressLabel.textContent = t('bulkAborted');
        break;
      }

      const r = rows[i];
      r.buyerInput.disabled = true;
      r.sellerInput.disabled = true;
      r.statusCell.className = 'sihz-pill sihz-pill-warn';
      r.statusCell.textContent = t('bulkStatusListing');
      progressLabel.textContent = t('bulkProgress', { done: i + 1, total: rows.length });

      if (r.sellerCents <= 0) {
        r.statusCell.className = 'sihz-pill sihz-pill-danger';
        r.statusCell.textContent = t('bulkStatusError');
        failCount += 1;
        continue;
      }

      try {
        const res = await callBridge<SellItemResponse>('SELL_ITEM', {
          appid: r.item.appid,
          contextid: r.item.contextid,
          assetid: r.item.assetid,
          amount: 1,
          sellerReceivesCents: r.sellerCents,
        });

        if (res.success) {
          listedIds.push(r.item.assetid);
          if (res.needs_mobile_confirmation || res.requires_confirmation) {
            r.statusCell.className = 'sihz-pill sihz-pill-warn';
            r.statusCell.textContent = t('bulkStatusConfirm');
            confirmCount += 1;
          } else {
            r.statusCell.className = 'sihz-pill sihz-pill-green';
            r.statusCell.textContent = t('bulkStatusListed');
            okCount += 1;
          }
        } else {
          r.statusCell.className = 'sihz-pill sihz-pill-danger';
          r.statusCell.textContent = res.message ? res.message.slice(0, 28) : t('bulkStatusError');
          failCount += 1;
        }
      } catch {
        r.statusCell.className = 'sihz-pill sihz-pill-danger';
        r.statusCell.textContent = t('bulkStatusError');
        failCount += 1;
      }

      progressFill.style.width = `${Math.round(((i + 1) / rows.length) * 100)}%`;

      if (i < rows.length - 1 && !aborted) {
        await new Promise((resolve) => window.setTimeout(resolve, Math.max(500, settings.rateLimitMs)));
      }
    }

    stopBtn.style.display = 'none';
    running = false;
    const summaryText = t('bulkFinished', { ok: okCount, confirm: confirmCount, failed: failCount });
    progressLabel.textContent = summaryText;
    showToast(summaryText, failCount > 0 ? 'warn' : 'success', 6000);
    onFinished?.(listedIds);
  });

  modal.footer.appendChild(
    el('div', { className: 'sihz-controls-row', style: { marginTop: '0' } }, [
      summaryItems,
      summaryBuyer,
      summaryFees,
      summaryNet,
    ]),
  );
  modal.footer.appendChild(
    el('div', { className: 'sihz-controls-row', style: { marginTop: '0' } }, [
      stopBtn,
      closeBtn,
      startBtn,
    ]),
  );
}
