// Minimal typed wrapper over Gecko's `browser` WebExtension API (with chrome fallback).

export interface StorageArea {
  get(keys?: string | string[] | Record<string, unknown> | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
  clear(): Promise<void>;
}

export interface WebExtBrowser {
  runtime: {
    id?: string;
    getURL(path: string): string;
    openOptionsPage(): Promise<void>;
    sendMessage<T = unknown>(message: unknown): Promise<T>;
    onMessage: {
      addListener(
        callback: (
          message: unknown,
          sender: { tab?: { id?: number; url?: string } },
          sendResponse: (response?: unknown) => void,
        ) => boolean | Promise<unknown> | void,
      ): void;
    };
    onInstalled: {
      addListener(callback: (details: { reason: string }) => void): void;
    };
  };
  storage: {
    local: StorageArea;
    onChanged: {
      addListener(
        callback: (
          changes: Record<string, { oldValue?: unknown; newValue?: unknown }>,
          areaName: string,
        ) => void,
      ): void;
    };
  };
  alarms: {
    create(name: string, alarmInfo: { delayInMinutes?: number; periodInMinutes?: number }): void;
    clear(name: string): Promise<boolean>;
    onAlarm: {
      addListener(callback: (alarm: { name: string }) => void): void;
    };
  };
  notifications: {
    create(
      id: string,
      options: {
        type: 'basic';
        iconUrl: string;
        title: string;
        message: string;
      },
    ): Promise<string>;
    onClicked: {
      addListener(callback: (notificationId: string) => void): void;
    };
  };
  action?: {
    setBadgeText(details: { text: string }): Promise<void>;
    setBadgeBackgroundColor(details: { color: string }): Promise<void>;
  };
  browserAction?: {
    setBadgeText(details: { text: string }): Promise<void>;
    setBadgeBackgroundColor(details: { color: string }): Promise<void>;
  };
  tabs: {
    create(createProperties: { url: string }): Promise<{ id?: number }>;
  };
  i18n: {
    getUILanguage(): string;
    getMessage(messageName: string, substitutions?: string | string[]): string;
  };
}

const root = globalThis as unknown as {
  browser?: WebExtBrowser;
  chrome?: WebExtBrowser;
};

export const webext: WebExtBrowser = (root.browser ?? root.chrome) as WebExtBrowser;
