<div align="center">
  <img src="public/icons/icon-128.png" width="72" height="72" alt="SIH Zen icon" />
  <h1>SIH Zen</h1>
  <p>Steam Inventory Helper WebExtension for Zen Browser and Mozilla Firefox.</p>
  <p>
    <img src="https://img.shields.io/badge/TypeScript-3178c6?style=flat-square&logo=typescript&logoColor=white&labelColor=0d1117" alt="TypeScript" />
    <img src="https://img.shields.io/badge/Gecko-MV2-21262d?style=flat-square&labelColor=0d1117" alt="Gecko MV2" />
    <img src="https://img.shields.io/badge/i18n-EN%20%2F%20FR-21262d?style=flat-square&labelColor=0d1117" alt="English and French" />
    <img src="https://img.shields.io/badge/License-MIT-21262d?style=flat-square&labelColor=0d1117" alt="MIT License" />
  </p>
  <p>
    <a href="#features">Features</a> ·
    <a href="#installation">Installation</a> ·
    <a href="#configuration">Configuration</a> ·
    <a href="#commands">Commands</a> ·
    <a href="#license">License</a>
  </p>
</div>

<p align="center">
  <img src="docs/options-preview.png" alt="SIH Zen settings page" width="100%" />
</p>

Adds inventory valuation, duplicate stacking, bulk selling, CS2 float and sticker lookup, market price comparison, and trade offer evaluation directly inside Steam Community. Built with a native Steam dark interface, configurable price sources (Skinport, Steam Market, and optional CSFloat), and full English / French localization.

<p align="center">
  <img src="docs/popup-preview.png" alt="SIH Zen toolbar popup" width="320" />
</p>

## Features

| Area | Capabilities |
| --- | --- |
| **Inventory** | Valuation for CS2, TF2, Dota 2, Rust, and Steam via Skinport, Steam Market, and optional CSFloat (with cached CDN fallback when rate-limited). One-click full loading (`LoadCompleteInventory()`), duplicate stacking (`×N`), filtering, sorting, multi-select (`Shift+Click`), and rate-limited bulk selling with exact buyer-pays / seller-receives Steam fee math and abort control. |
| **CS2 Details** | Wear tier badges (`FN`, `MW`, `FT`, `WW`, `BS`), trade-lock countdown badges, applied stickers and charms with estimated value, float / pattern seed / Doppler phase lookup via CSFloat or a self-hosted `csfloat/inspect` server, inspect link copy, and a `0.00–1.00` wear bar. |
| **Market** | Listing comparison bar showing Steam lowest, net seller payout, Skinport or CSFloat reference price, and arbitrage percentage. Configurable listings per page (`10` / `25` / `50` / `100`), per-listing or batch float checks, sorting by price or float, and active listings bulk cancellation. |
| **Trade Offers & Profile** | Live value totals, net difference, imbalance and empty-receive warnings, quick-add controls, optional incoming-offer notifications, and a compact profile bar with SteamID64 copy, quick links (Inventory, CSFloat, SteamDB, SteamRep), and on-demand public CS2 inventory estimation. |

## Requirements

- **Zen Browser** or **Firefox 121+**
- **Node.js 20+** and **npm** (to build from source)

## Installation

### From Source (Temporary Add-on)

```bash
git clone https://github.com/Lazy-BOT19/sih-zen-firefox.git
cd sih-zen-firefox
npm install
npm run build
```

1. Open `about:debugging#/runtime/this-firefox` in Zen Browser or Firefox.
2. Click **Load Temporary Add-on…** and select `dist/manifest.json`.
3. Reload any open Steam Community tab.

### Build `.xpi` Package

```bash
npm run package
```

Generates `web-ext-artifacts/sih-zen-firefox-1.0.0.xpi`.

## Configuration

Click the toolbar icon to switch language (`EN` / `FR`), currency, and price source, or toggle modules. Open **Settings** for full options:

<details>
<summary>Settings sections</summary>

- **General**: language (`Auto`, `English`, `Français`), display currency, default AppID, Steam and publisher fee percentages.
- **Pricing & APIs**: primary price source, cache TTL, Steam request delay, optional CSFloat API key, and optional self-hosted `csfloat/inspect` server URL.
- **Inventory & Sell**: quick-sell mode, auto-load prices, default stacking, sticker values, and trade-lock badges.
- **Trades & Alerts**: imbalance warning threshold, empty-receive warning, and background notifications.
- **Backup & Cache**: export/import settings JSON, clear cache, or reset to defaults.

</details>

## Commands

| Command | Description |
| --- | --- |
| `npm run icons` | Regenerate PNG/SVG icons in `public/icons/` |
| `npm run build` | Bundle TypeScript sources into `dist/` |
| `npm run package` | Build and package `.xpi` into `web-ext-artifacts/` |
| `npm run typecheck` | Run strict TypeScript type checking |
| `npm test` | Run Vitest unit tests |
| `npm run lint:ext` | Lint `dist/` with `web-ext` |

## License

[MIT](LICENSE)
