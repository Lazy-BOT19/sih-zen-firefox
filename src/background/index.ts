import { clearAllCaches, getCacheStats, getSettings, saveSettings } from '../shared/storage';
import type { RuntimeMessage } from '../shared/types';
import { webext } from '../shared/webext';
import { inspectFloat } from './float-service';
import { getPricesBatch, getSkinportBulkMap } from './pricing-service';
import {
  checkIncomingTradeOffers,
  configureTradeAlarm,
  TRADE_ALARM_NAME,
} from './trade-monitor';

webext.runtime.onInstalled.addListener(() => {
  void configureTradeAlarm();
});

webext.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === TRADE_ALARM_NAME) {
    void checkIncomingTradeOffers(true);
  }
});

webext.notifications.onClicked.addListener((notificationId) => {
  if (notificationId.startsWith('sihz_trade_')) {
    void webext.tabs.create({ url: 'https://steamcommunity.com/my/tradeoffers/' });
  }
});

async function handleMessage(msg: RuntimeMessage): Promise<unknown> {
  switch (msg.type) {
    case 'GET_PRICES':
      return getPricesBatch(msg.currency, msg.items, {
        fetchLivePrimary: msg.fetchLivePrimary,
        fetchLiveSteam: msg.fetchLiveSteam,
        fetchCsfloat: msg.fetchCsfloat,
      });
    case 'GET_SKINPORT_BULK':
      return getSkinportBulkMap(msg.appId, msg.currency, msg.forceRefresh);
    case 'GET_FLOAT':
      return inspectFloat(msg.inspectLink);
    case 'GET_SETTINGS':
      return getSettings();
    case 'UPDATE_SETTINGS': {
      const next = await saveSettings(msg.patch);
      if (
        'enableTradeNotifications' in msg.patch ||
        'tradeCheckIntervalMinutes' in msg.patch
      ) {
        await configureTradeAlarm();
      }
      return next;
    }
    case 'GET_CACHE_STATS':
      return getCacheStats();
    case 'CLEAR_CACHE':
      await clearAllCaches();
      return { ok: true };
    case 'CHECK_TRADE_OFFERS': {
      const count = await checkIncomingTradeOffers(false);
      return { count };
    }
    default:
      return { ok: false, error: 'Unknown message type' };
  }
}

const hasNativeBrowserPromise = typeof (globalThis as { browser?: unknown }).browser !== 'undefined';

webext.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const msg = message as RuntimeMessage | undefined;
  if (!msg || typeof msg.type !== 'string') {
    return false;
  }

  const promise = handleMessage(msg).catch((err) => {
    console.error('[SIH Zen Background] Error handling message:', msg.type, err);
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  });

  if (hasNativeBrowserPromise) {
    return promise;
  }

  void promise.then((result) => sendResponse(result));
  return true;
});
