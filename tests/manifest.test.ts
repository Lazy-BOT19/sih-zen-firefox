import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('manifest.json (Gecko MV2)', () => {
  const manifest = JSON.parse(fs.readFileSync(path.resolve('public/manifest.json'), 'utf8'));

  it('targets Gecko Manifest V2 for auto-granted host permissions on Zen & Firefox', () => {
    expect(manifest.manifest_version).toBe(2);
    expect(manifest.browser_specific_settings?.gecko?.id).toBeTruthy();
    expect(manifest.browser_specific_settings?.gecko?.strict_min_version).toBeTruthy();
    expect(manifest.browser_action?.default_popup).toBe('popup/popup.html');
    expect(manifest.host_permissions).toBeUndefined();
    expect(manifest.permissions).toContain('https://steamcommunity.com/*');
    expect(manifest.permissions).toContain('https://api.skinport.com/*');
    expect(manifest.permissions).toContain('https://csfloat.com/*');
    expect(manifest.permissions).toContain('https://prices.csgotrader.app/*');
  });

  it('uses non-persistent background.scripts and MV2 web_accessible_resources', () => {
    expect(Array.isArray(manifest.background?.scripts)).toBe(true);
    expect(manifest.background.scripts).toContain('background.js');
    expect(manifest.background.persistent).toBe(false);
    expect(manifest.background.service_worker).toBeUndefined();
    expect(manifest.web_accessible_resources).toContain('page-bridge.js');
  });

  it('references existing icon files and valid locale placeholders', () => {
    expect(manifest.name).toMatch(/^__MSG_.+__$/);
    expect(manifest.description).toMatch(/^__MSG_.+__$/);
    for (const iconPath of Object.values(manifest.icons) as string[]) {
      expect(fs.existsSync(path.resolve('public', iconPath))).toBe(true);
    }
  });
});
