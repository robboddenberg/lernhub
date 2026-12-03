# SESSION-STATE: IHK Lern-Hub (Public PWA)

- **Stand:** 2026-12-03
- **Version:** v2.0 (Offline-First Static PWA fuer GitHub Pages)
- **Live-URL:** `https://robboddenberg.github.io/lernhub/`
- **Erledigt:**
  - Komplette Offline-First PWA (`index.html`, `styles.css`, `sm2.js`, `app.js`, `manifest.json`, `sw.js`, `icon.svg`, `public_bundle.json`) in `frontend/` und 1:1 im Root gespiegelt.
  - Datenstand: `10` Faecher, `55` Themen / Haeppchen, `156/156` Multiple-Choice- & Karteikarten-Fragen (`bundle_hash: c67ad70a13262bd8`, `cache_name: lernhub-v2-c67ad70a`).
  - Qualitaet & Security: `5 passed` in `tests/test_public_pwa.py` (inkl. `node`-Tests fuer `sm2.js`), Zero-CDN, Zero-Dash, Adversarial Security Audit bestanden (`0` Privacy-Treffer).
