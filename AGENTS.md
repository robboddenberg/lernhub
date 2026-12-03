# AGENTS.md: IHK Lern-Hub (Public GitHub Pages PWA)

## Zweck & Architektur
- Reine statische, 100 % Offline-First Progressive Web App (PWA) fuer die IT-Systemelektroniker-Ausbildung (IHK AP1/AP2 & Lernfelder).
- Oeffentliches GitHub-Pages-Repository (`robboddenberg/lernhub`).
- Bewusste Ausnahme zu `00-app-standard/HANDBUCH.md`: kein eigenes Backend, kein `data/`-Serverordner; aller Lernfortschritt liegt lokal im Browser (`localStorage`) mit 1-Klick-JSON-Backup (Export/Import inkl. deterministischem Merge).

## Verbindliche Regeln
1. **Strikter Datenschutz:** Niemals Lehrernamen, Schulnamen, Betriebsnamen, E-Mail-Adressen, lokale Dateipfade oder Rohdatei-Verweise einchecken. Vor jedem Push muss `pytest` (inkl. komplettem Privacy-Gate) gruen sein.
2. **Zero-CDN:** Keine externen Fonts, Skripte oder CSS-CDNs. System-Font-Stack und lokale Assets in `frontend/` und Root.
3. **Dual-Spiegelung:** Jede Aenderung an `frontend/` (`index.html`, `styles.css`, `sm2.js`, `app.js`, `manifest.json`, `sw.js`, `icon.svg`, `public_bundle.json`) muss 1:1 im Repository-Root gespiegelt sein (geprueft durch `tests/test_public_pwa.py`).
4. **Sprache & Stil:** Deutsch, keine En-Dashes oder Em-Dashes, keine System-Emojis statt Vektor-Icons (`1.75px` SVG).
