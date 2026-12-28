import { resolveLanguage, t } from '../shared/i18n';
import { getSettings } from '../shared/storage';
import { webext } from '../shared/webext';

export const TRADE_ALARM_NAME = 'sihz_trade_check';
const LAST_COUNT_KEY = 'sihz_last_trade_count';

export async function configureTradeAlarm(): Promise<void> {
  const settings = await getSettings();
  await webext.alarms.clear(TRADE_ALARM_NAME);
  if (settings.enableTradeNotifications) {
    const period = Math.max(2, settings.tradeCheckIntervalMinutes || 5);
    webext.alarms.create(TRADE_ALARM_NAME, {
      delayInMinutes: 1,
      periodInMinutes: period,
    });
  } else {
    const actionApi = webext.browserAction ?? webext.action;
    await actionApi?.setBadgeText({ text: '' });
  }
}

export async function checkIncomingTradeOffers(notifyOnIncrease = true): Promise<number> {
  try {
    const res = await fetch('https://steamcommunity.com/my/tradeoffers/', {
      credentials: 'include',
    });
    if (!res.ok) return 0;
    const html = await res.text();

    // Count active incoming trade offer containers without DOM parsing in background.
    const incomingMatches = html.match(/id="tradeofferid_\d+"/g);
    const activeCount = incomingMatches ? incomingMatches.length : 0;

    const actionApi = webext.browserAction ?? webext.action;
    await actionApi?.setBadgeBackgroundColor({ color: '#0ea5e9' });
    await actionApi?.setBadgeText({ text: activeCount > 0 ? String(activeCount) : '' });

    const stored = await webext.storage.local.get(LAST_COUNT_KEY);
    const prevCount = typeof stored[LAST_COUNT_KEY] === 'number' ? stored[LAST_COUNT_KEY] : 0;
    await webext.storage.local.set({ [LAST_COUNT_KEY]: activeCount });

    if (notifyOnIncrease && activeCount > prevCount) {
      const settings = await getSettings();
      if (settings.enableTradeNotifications) {
        const lang = resolveLanguage(settings.language, webext.i18n.getUILanguage());
        await webext.notifications.create(`sihz_trade_${Date.now()}`, {
          type: 'basic',
          iconUrl: webext.runtime.getURL('icons/icon-128.png'),
          title: t('notifTradeTitle', undefined, lang),
          message: t('notifTradeBody', { count: activeCount }, lang),
        });
      }
    }

    return activeCount;
  } catch (err) {
    console.warn('[SIH Zen] Trade offer check failed:', err);
    return 0;
  }
}
