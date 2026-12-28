import { formatCurrency, resolveSteamCurrencyCode } from '../../shared/currency';
import { getActiveLanguage, resolveLanguage, setActiveLanguage, t } from '../../shared/i18n';
import type { PageContextData, ResolvedCurrencyCode } from '../../shared/types';
import { webext } from '../../shared/webext';
import { callBridge } from '../common/bridge-client';
import { el, showToast } from '../common/dom';
import { bgGetSettings, bgGetSkinportBulk } from '../common/messenger';

async function initProfile(): Promise<void> {
  // Skip sub-pages such as /inventory, /tradeoffers, /friends, etc.
  const cleanPath = window.location.pathname.replace(/\/+$/, '');
  if (!/^\/(id|profiles)\/[^/]+$/.test(cleanPath)) return;

  const settings = await bgGetSettings();
  if (!settings.enableProfileBar) return;

  setActiveLanguage(resolveLanguage(settings.language, webext.i18n.getUILanguage()));

  let pageCtx: PageContextData;
  try {
    pageCtx = await callBridge<PageContextData>('GET_PAGE_CONTEXT');
  } catch {
    return;
  }

  const steamId64 =
    pageCtx.profileSteamId ??
    cleanPath.match(/^\/profiles\/(\d{17})$/)?.[1] ??
    null;
  if (!steamId64) return;

  const currency: ResolvedCurrencyCode =
    settings.currency !== 'AUTO'
      ? settings.currency
      : resolveSteamCurrencyCode(pageCtx.walletCurrencyId, 'EUR');
  const lang = getActiveLanguage();

  const header =
    document.querySelector('.profile_header_actions') ??
    document.querySelector('.profile_header_bg_texture') ??
    document.querySelector('.profile_header');
  if (!header || document.getElementById('sihz-profile-bar')) return;

  const estimateOut = el('span', { className: 'sihz-pill', style: { display: 'none' } });
  const estimateBtn = el('button', {
    type: 'button',
    className: 'sihz-btn sihz-btn-primary',
    text: t('profileEstimateCs2'),
    on: {
      click: async () => {
        estimateBtn.disabled = true;
        estimateBtn.textContent = t('profileEstimating');
        estimateOut.style.display = 'none';
        try {
          const [invRes, skinportMap] = await Promise.all([
            fetch(`https://steamcommunity.com/inventory/${steamId64}/730/2?l=english&count=200`),
            bgGetSkinportBulk(730, currency),
          ]);
          if (!invRes.ok) {
            estimateOut.className = 'sihz-pill sihz-pill-warn';
            estimateOut.textContent = t('profileEstimatePrivate');
            estimateOut.style.display = 'inline-flex';
            return;
          }
          const data = (await invRes.json()) as {
            assets?: Array<{ classid: string; instanceid: string }>;
            descriptions?: Array<{ classid: string; instanceid: string; market_hash_name?: string }>;
          };
          const descMap = new Map<string, string>();
          for (const d of data.descriptions ?? []) {
            if (d.market_hash_name) {
              descMap.set(`${d.classid}_${d.instanceid}`, d.market_hash_name);
            }
          }
          let total = 0;
          const assets = data.assets ?? [];
          for (const a of assets) {
            const name = descMap.get(`${a.classid}_${a.instanceid}`);
            if (!name) continue;
            const entry = skinportMap[name];
            if (entry) total += entry.min ?? entry.suggested ?? 0;
          }
          estimateOut.className = 'sihz-pill sihz-pill-green';
          estimateOut.textContent = t('profileEstimateResult', {
            value: formatCurrency(total, currency, lang),
            count: assets.length,
          });
          estimateOut.style.display = 'inline-flex';
        } catch {
          estimateOut.className = 'sihz-pill sihz-pill-warn';
          estimateOut.textContent = t('profileEstimatePrivate');
          estimateOut.style.display = 'inline-flex';
        } finally {
          estimateBtn.disabled = false;
          estimateBtn.textContent = t('profileEstimateCs2');
        }
      },
    },
  });

  const bar = el('div', { id: 'sihz-profile-bar', className: 'sihz-panel' }, [
    el('div', { className: 'sihz-controls-row', style: { marginTop: '0' } }, [
      el('div', { className: 'sihz-brand', style: { marginRight: '6px' } }, [
        el('span', { className: 'sihz-brand-dot' }),
        document.createTextNode(t('profileBarTitle')),
      ]),
      el('button', {
        type: 'button',
        className: 'sihz-btn',
        text: `${t('profileSteamId')}: ${steamId64}`,
        on: {
          click: async () => {
            await navigator.clipboard.writeText(steamId64).catch(() => undefined);
            showToast(t('copied'), 'success');
          },
        },
      }),
      el('a', {
        className: 'sihz-btn',
        href: `https://steamcommunity.com/profiles/${steamId64}/inventory/`,
        text: t('profileInventory'),
      }),
      el('a', {
        className: 'sihz-btn',
        href: `https://csfloat.com/profile/${steamId64}`,
        target: '_blank',
        rel: 'noopener noreferrer',
        text: 'CSFloat',
      }),
      el('a', {
        className: 'sihz-btn',
        href: `https://steamdb.info/calculator/${steamId64}/`,
        target: '_blank',
        rel: 'noopener noreferrer',
        text: 'SteamDB',
      }),
      el('a', {
        className: 'sihz-btn',
        href: `https://steamrep.com/profiles/${steamId64}`,
        target: '_blank',
        rel: 'noopener noreferrer',
        text: 'SteamRep',
      }),
      estimateBtn,
      estimateOut,
    ]),
  ]);

  const insertAfter = document.querySelector('.profile_header_bg');
  if (insertAfter?.parentElement) {
    insertAfter.parentElement.insertBefore(bar, insertAfter.nextSibling);
  } else {
    header.appendChild(bar);
  }
}

void initProfile();
