# CONSTRAINTS: IHK Lern-Hub (Public PWA)

1. **Public-Only & Privacy-Gate:** Das Repository ist oeffentlich (`robboddenberg/lernhub`). Keine Personen-, Lehrer-, Schul- oder Betriebsnamen, keine E-Mails, keine Rohdatei-Verweise, keine lokalen Pfade.
2. **HANDBUCH-Ausnahme (Statische PWA):** Bewusst ohne Python-Backend, da die App direkt ueber GitHub Pages (`https://robboddenberg.github.io/lernhub/`) ohne laufenden Heim-PC im Browser und offline auf dem Smartphone laeuft.
3. **Zero-CDN & Offline-First:** Keine externen Skripte, Stylesheets oder Fonts. Alle Assets werden lokal ueber `sw.js` (Stale-While-Revalidate) gecacht.
4. **PWA-Paritaet:** `frontend/` und Repository-Root halten identische Kopien der `8` Web-Dateien (`index.html`, `styles.css`, `sm2.js`, `app.js`, `manifest.json`, `sw.js`, `icon.svg`, `public_bundle.json`).
5. **Barrierefreiheit & Design:** Tag/Nacht-Modus, ADHS-Fokus-Modus, Touch-Ziele mindestens `44px`, `tabular-nums` fuer Zahlen/Timer, `1.75px` SVG-Icons ohne System-Emojis, keine En-/Em-Dashes.
6. **Test-Gate (Floor Guard):** `pytest` in `tests/test_public_pwa.py` (inkl. `node`-Ausfuehrung von `sm2.js`) muss vor jedem Push mit `0` Fehlern und `0` Skips bestehen.
