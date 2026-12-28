import { BRIDGE_CHANNEL } from '../../shared/constants';
import type { BridgeRequest, BridgeResponse } from '../../shared/types';
import { webext } from '../../shared/webext';

let injected = false;
let reqCounter = 0;

export function ensurePageBridge(): Promise<void> {
  if (injected) return Promise.resolve();
  const existing = document.querySelector('script[data-sihz-bridge="true"]');
  if (existing) {
    injected = true;
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = webext.runtime.getURL('page-bridge.js');
    script.dataset.sihzBridge = 'true';
    script.async = false;
    script.onload = () => {
      injected = true;
      resolve();
    };
    script.onerror = () => {
      resolve();
    };
    (document.head ?? document.documentElement).appendChild(script);
  });
}

export async function callBridge<T = unknown>(
  action: BridgeRequest['action'],
  payload?: Record<string, unknown>,
  timeoutMs = 30_000,
): Promise<T> {
  await ensurePageBridge();

  const id = `sihz_${Date.now()}_${++reqCounter}`;
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      window.removeEventListener('message', onMessage);
      reject(new Error(`Bridge timeout for action: ${action}`));
    }, timeoutMs);

    const onMessage = (event: MessageEvent) => {
      if (event.source !== window) return;
      const res = event.data as BridgeResponse | undefined;
      if (!res || res.channel !== BRIDGE_CHANNEL || res.direction !== 'to-content' || res.id !== id) {
        return;
      }
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      if (res.ok) {
        resolve(res.data as T);
      } else {
        reject(new Error(res.error ?? `Bridge error: ${action}`));
      }
    };

    window.addEventListener('message', onMessage);
    const req: BridgeRequest = {
      channel: BRIDGE_CHANNEL,
      direction: 'to-page',
      id,
      action,
      payload,
    };
    window.postMessage(req, window.location.origin);
  });
}
