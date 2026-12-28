import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

describe('manifest.json (Gecko MV3)', () => {
  const manifest = JSON.parse(fs.readFileSync(path.resolve('public/manifest.json'), 'utf8'));

  it('targets Manifest V3 with Gecko browser_specific_settings', () => {
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.browser_specific_settings?.gecko?.id).toBeTruthy();
    expect(manifest.browser_specific_settings?.gecko?.strict_min_version).toBeTruthy();
  });

  it('uses Gecko background.scripts and not Chromium service_worker', () => {
    expect(Array.isArray(manifest.background?.scripts)).toBe(true);
    expect(manifest.background.scripts).toContain('background.js');
    expect(manifest.background.service_worker).toBeUndefined();
  });

  it('references existing icon files and valid locale placeholders', () => {
    expect(manifest.name).toMatch(/^__MSG_.+__$/);
    expect(manifest.description).toMatch(/^__MSG_.+__$/);
    for (const iconPath of Object.values(manifest.icons) as string[]) {
      expect(fs.existsSync(path.resolve('public', iconPath))).toBe(true);
    }
  });
});
