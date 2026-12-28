# SIH Zen

A WebExtension (Gecko Manifest V2) for **Zen Browser** and **Mozilla Firefox** that adds inventory valuation, item stacking, bulk selling, CS2 float and sticker lookup, market price comparison, and trade offer evaluation to Steam Community. Supports **English** and **French**.

## Features

- **Inventory**
  - Values items across CS2, TF2, Dota 2, Rust, and Steam using Skinport, Steam Market, and optional CSFloat prices (with cached CDN fallback when rate-limited).
  - One-click full inventory loading (`LoadCompleteInventory()`).
  - Duplicate item stacking (`×N`), filtering (search, marketable, tradable, with stickers), and sorting.
  - Multi-select (`Shift+Click`, select duplicates) and rate-limited bulk selling with presets (`Lowest - 0.01`, `Lowest`, `Median`, `% offset`), exact buyer-pays / seller-receives Steam fee math, abort control, and Mobile Authenticator status prompts.
- **CS2 Details**
  - Wear tier badges (`FN`, `MW`, `FT`, `WW`, `BS`), trade-lock countdown badges, and applied stickers/charms with estimated value.
  - Float value, pattern seed, and Doppler phase lookup via CSFloat or a self-hosted `csfloat/inspect` server, plus inspect link copy and a 0.00–1.00 wear bar.
- **Market**
  - Listing comparison bar showing Steam lowest, net seller payout, Skinport or CSFloat reference price, and arbitrage percentage.
  - Configurable listings per page (`10` / `25` / `50` / `100`), per-listing or batch CS2 float checks, and sorting by price or float.
  - Active listings summary with checkboxes for bulk cancellation.
- **Trade Offers & Profile**
  - Live value totals, net difference, and imbalance/empty-receive warnings inside trade offers, plus quick-add controls and badges on the trade offers list.
  - Optional background notifications for incoming trade offers.
  - Compact Steam profile bar with SteamID64 copy, quick links (Inventory, CSFloat, SteamDB, SteamRep), and on-demand public CS2 inventory estimation.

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

Click the toolbar icon to switch language (`EN` / `FR`), currency, and price source, or toggle modules. Open **Settings** for:

- **General**: language (`Auto`, `English`, `Français`), display currency, default AppID, Steam and publisher fee percentages.
- **Pricing & APIs**: primary price source, cache TTL, Steam request delay, optional CSFloat API key, and optional self-hosted `csfloat/inspect` server URL.
- **Inventory & Sell**: quick-sell mode, auto-load prices, default stacking, sticker values, and trade-lock badges.
- **Trades & Alerts**: imbalance warning threshold, empty-receive warning, and background notifications.
- **Backup & Cache**: export/import settings JSON, clear cache, or reset to defaults.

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
