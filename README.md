# benjaminsiciliano.com

**Personal website of Benjamin Siciliano, PhD — static HTML, CSS, and 2D Canvas Bayer-dither visuals deployed to GitHub Pages.**

[![Checks](https://github.com/benj-sic/benjaminsiciliano.com/actions/workflows/checks.yml/badge.svg)](https://github.com/benj-sic/benjaminsiciliano.com/actions/workflows/checks.yml)
[![Deploy](https://github.com/benj-sic/benjaminsiciliano.com/actions/workflows/deploy.yml/badge.svg)](https://github.com/benj-sic/benjaminsiciliano.com/actions/workflows/deploy.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-111114.svg)](LICENSE)

[Live site](https://benjaminsiciliano.com) · [Local preview](#local-preview) · [Verification](#verification) · [Structure](#structure)

## Local preview

No build step or package installation is required. Serve the repository root with any static HTTP server:

```bash
python3 -m http.server 8000
```

Open `http://localhost:8000` in a browser.

## Verification

Run the static HTML/asset/CNAME validator and JavaScript syntax check:

```bash
python3 scripts/check_site.py
for f in js/*.js; do node --check "$f"; done
```

## Structure

- `index.html` — Single-page semantic layout structured from high-level identity down to basal contact.
- `css/tokens.css`, `css/main.css` — Light/dark high-contrast tokens and responsive layout rules.
- `js/theme.js`, `js/dither.js`, `js/main.js` — Theme switcher, 8×8 Bayer dither portrait, and scroll-linked layer canvases.
- `assets/` — Headshot and pixel-step SVG favicon.
- `CNAME` — Custom domain configuration for GitHub Pages (`benjaminsiciliano.com`).
- `.github/workflows/` — PR validation (`checks.yml`) and GitHub Pages deployment (`deploy.yml`).

## Issues & License

Report issues via [GitHub Issues](https://github.com/benj-sic/benjaminsiciliano.com/issues). Licensed under the [MIT License](LICENSE).
