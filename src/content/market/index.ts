import { resolveLanguage, setActiveLanguage } from '../../shared/i18n';
import type { PageContextData } from '../../shared/types';
import { webext } from '../../shared/webext';
import { callBridge } from '../common/bridge-client';
import { bgGetSettings } from '../common/messenger';
import { initMarketHomePage } from './home';
import { initMarketListingPage } from './listing';

async function initMarket(): Promise<void> {
  const settings = await bgGetSettings();
  if (!settings.enableMarket) return;

  setActiveLanguage(resolveLanguage(settings.language, webext.i18n.getUILanguage()));

  let pageCtx: PageContextData;
  try {
    pageCtx = await callBridge<PageContextData>('GET_PAGE_CONTEXT');
  } catch {
    pageCtx = {
      sessionId: null,
      steamId: null,
      walletCurrencyId: null,
      walletBalance: null,
      walletFeeBase: null,
      walletPublisherFeePercent: null,
      walletFeePercent: null,
      profileSteamId: null,
      profilePersonaName: null,
      countryCode: null,
    };
  }

  if (window.location.pathname.startsWith('/market/listings/')) {
    await initMarketListingPage(settings, pageCtx);
  } else {
    initMarketHomePage(settings, pageCtx);
  }
}

void initMarket();
