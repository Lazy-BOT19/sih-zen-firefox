import { formatCurrency, parseSteamPrice, resolveSteamCurrencyCode } from '../../shared/currency';
import { getActiveLanguage, t } from '../../shared/i18n';
import type { ExtensionSettings, PageContextData, ResolvedCurrencyCode } from '../../shared/types';
import { callBridge } from '../common/bridge-client';
import { el, showToast } from '../common/dom';

export function initMarketHomePage(
  settings: ExtensionSettings,
  pageCtx: PageContextData,
): void {
  const activeContainer = document.getElementById('tabContentsMyActiveMarketListingsRows');
  if (!activeContainer || !activeContainer.parentElement) return;

  const currency: ResolvedCurrencyCode =
    settings.currency !== 'AUTO'
      ? settings.currency
      : resolveSteamCurrencyCode(pageCtx.walletCurrencyId, 'EUR');
  const lang = getActiveLanguage();

  const summaryBuyer = el('div', { className: 'sihz-stat-value', text: '—' });
  const summaryNet = el('div', { className: 'sihz-stat-value is-accent', text: '—' });
  const summaryCount = el('div', { className: 'sihz-stat-value', text: '0' });

  const selectedIds = new Set<string>();
  const cancelBtn = el('button', {
    type: 'button',
    className: 'sihz-btn sihz-btn-danger',
    text: t('marketCancelSelected', { count: 0 }),
    disabled: true,
  });

  const selectAllBtn = el('button', {
    type: 'button',
    className: 'sihz-btn',
    text: t('marketSelectAll'),
  });

  const panel = el('div', { id: 'sihz-active-listings-bar', className: 'sihz-panel' }, [
    el('div', { className: 'sihz-panel-header' }, [
      el('div', { className: 'sihz-brand' }, [
        el('span', { className: 'sihz-brand-dot' }),
        document.createTextNode(t('marketActiveTotalTitle')),
      ]),
    ]),
    el('div', { className: 'sihz-stats-grid' }, [
      el('div', { className: 'sihz-stat-card' }, [
        el('div', { className: 'sihz-stat-label', text: t('bulkSummaryItems') }),
        summaryCount,
      ]),
      el('div', { className: 'sihz-stat-card' }, [
        el('div', { className: 'sihz-stat-label', text: t('marketTotalBuyerPays') }),
        summaryBuyer,
      ]),
      el('div', { className: 'sihz-stat-card' }, [
        el('div', { className: 'sihz-stat-label', text: t('marketTotalSellerNet') }),
        summaryNet,
      ]),
    ]),
    el('div', { className: 'sihz-controls-row' }, [selectAllBtn, cancelBtn]),
  ]);

  activeContainer.parentElement.insertBefore(panel, activeContainer);

  const updateCancelBtn = () => {
    cancelBtn.textContent = t('marketCancelSelected', { count: selectedIds.size });
    cancelBtn.disabled = selectedIds.size === 0;
  };

  const scanListings = () => {
    const rows = Array.from(activeContainer.querySelectorAll<HTMLElement>('.market_listing_row'));
    let totalBuyer = 0;
    let totalNet = 0;

    for (const row of rows) {
      const idMatch = row.id.match(/mylisting_(\d+)/);
      const listingId = idMatch?.[1];
      const priceEl = row.querySelector<HTMLElement>('.market_listing_price span span');
      if (priceEl) {
        const spans = row.querySelectorAll<HTMLElement>('.market_listing_price span span');
        const buyerVal = parseSteamPrice(spans[0]?.textContent);
        const netVal = parseSteamPrice(spans[1]?.textContent);
        if (buyerVal !== null) totalBuyer += buyerVal;
        if (netVal !== null) totalNet += netVal;
      }

      if (listingId && !row.querySelector('.sihz-listing-checkbox')) {
        const cb = el('input', {
          type: 'checkbox',
          className: 'sihz-listing-checkbox',
          checked: selectedIds.has(listingId),
        });
        cb.addEventListener('change', () => {
          if (cb.checked) selectedIds.add(listingId);
          else selectedIds.delete(listingId);
          updateCancelBtn();
        });
        const imgHolder = row.querySelector('.market_listing_item_img_container') ?? row.firstElementChild;
        if (imgHolder?.parentElement) {
          imgHolder.parentElement.insertBefore(cb, imgHolder);
        }
      }
    }

    summaryCount.textContent = String(rows.length);
    summaryBuyer.textContent = formatCurrency(totalBuyer, currency, lang);
    summaryNet.textContent = formatCurrency(totalNet, currency, lang);
    updateCancelBtn();
  };

  selectAllBtn.addEventListener('click', () => {
    const checkboxes = activeContainer.querySelectorAll<HTMLInputElement>('.sihz-listing-checkbox');
    const allChecked = Array.from(checkboxes).every((c) => c.checked);
    checkboxes.forEach((cb) => {
      cb.checked = !allChecked;
      const row = cb.closest<HTMLElement>('.market_listing_row');
      const id = row?.id.match(/mylisting_(\d+)/)?.[1];
      if (!id) return;
      if (cb.checked) selectedIds.add(id);
      else selectedIds.delete(id);
    });
    updateCancelBtn();
  });

  cancelBtn.addEventListener('click', async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    if (!window.confirm(t('marketCancelConfirm', { count: ids.length }))) return;

    cancelBtn.disabled = true;
    let ok = 0;
    for (const id of ids) {
      const res = await callBridge<{ success: boolean }>('CANCEL_LISTING', { listingId: id });
      if (res.success) {
        ok += 1;
        selectedIds.delete(id);
        document.getElementById(`mylisting_${id}`)?.remove();
      }
      await new Promise((resolve) => window.setTimeout(resolve, 450));
    }

    showToast(t('marketCancelledDone', { ok, total: ids.length }), ok === ids.length ? 'success' : 'warn');
    scanListings();
  });

  scanListings();
}
