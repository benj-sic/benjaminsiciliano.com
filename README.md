# benjaminsiciliano.com

**Personal website and portfolio for Benjamin Siciliano, PhD.** Currently a minimal placeholder ready for a redesign.

[![Checks](https://github.com/benj-sic/benjaminsiciliano.com/actions/workflows/checks.yml/badge.svg)](https://github.com/benj-sic/benjaminsiciliano.com/actions/workflows/checks.yml)
[![Node 18+](https://img.shields.io/badge/Node-18%2B-339933)](package.json)
[![MIT License](https://img.shields.io/badge/License-MIT-2563EB)](LICENSE)

[Quickstart](#quickstart) &nbsp; [Deployment](#deployment) &nbsp; [Documentation and support](#documentation-and-support)

## Quickstart

Requires Node.js 18 or newer.

```bash
git clone https://github.com/benj-sic/benjaminsiciliano.com.git
cd benjaminsiciliano.com
npm install
npm start
```

The development server opens at `http://localhost:3000`.

To run tests and build the production bundle:

```bash
npm test -- --watchAll=false
npm run build
```

## Deployment

Pushes to `main` build `build/` and deploy to GitHub Pages via [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml), with `public/CNAME` configuring the custom domain `benjaminsiciliano.com`.

## Documentation and support

- Report bugs or issues in [GitHub Issues](https://github.com/benj-sic/benjaminsiciliano.com/issues).

## License

Released under the [MIT License](LICENSE).
