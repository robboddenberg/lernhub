# SESSION-STATE: IHK Lern-Hub (Public PWA)

- **Stand:** 2026-12-03
- **Version:** v2.1 (IHK-Langzeit-Wissenspool, Formelsammlung, Rechenweg-Aufdecker, Tagesziel & Phase-5-UI-Fix)
- **Live-URL:** `https://robboddenberg.github.io/lernhub/`
- **Erledigt (v2.1):**
  - Kritischer Phase-5-Browser-Bug behoben: `[hidden] { display: none !important; }` in `styles.css` (Werkzeuge-Sheet beim Start sauber geschlossen), `> Korrektur Hinweis :`-Fragment aus Haeppchen entfernt.
  - Multi-Zyklus-Wissenspool: `40` automatische IHK-Langzeit-Themen (`AP1`/`AP2`, `104` Fragen) + 1-Klick-Pinning fuer beliebige Themen & Fragen (`pinned_topics`, `unpinned_topics`, `pinned_questions`), nahtlos ueber `KA01`, `KA02`, ... hinweg.
  - Neue v2.1 Lern-Features: Schritt-fuer-Schritt-Rechenweg & Hinweise in Karten/Quiz/Pruefung, Volltextsuche & kompakte Formelsammlung, Tagesziel & Beherrschungsstatistik, konfigurierbare Pruefung (`10`/`20`/`30` Fragen) mit Themen-Schwaechenanalyse, Quiz-Tastatur-Shortcuts & mobile Swipe-Geste.
  - Qualitaet & Security: `6 passed` in `tests/test_public_pwa.py` (inkl. `node`-Tests fuer `sm2.js` v2.1), Zero-CDN, Zero-Dash, `0` Privacy-Treffer ueber das gesamte Repo inkl. `tests/`.
