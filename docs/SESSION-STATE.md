# SESSION-STATE: IHK Lern-Hub (Public PWA)

- **Stand:** 2026-12-03
- **Version:** v2.1.1 (IHK-Langzeit-Wissenspool, 1-Klick-Pinning, Rechenweg-Aufdecker, Formelsammlung, Tagesziel, Live-Browser-verifiziert)
- **Live-URL:** `https://robboddenberg.github.io/lernhub/`
- **Erledigt:**
  - Multi-Zyklus-Wissenspool (`10` Faecher, `55` Haeppchen, `156/156` MC-Fragen, `40` automatische IHK-Langzeit-Themen / `104` Fragen + 1-Klick-Pinning fuer alle Themen & Fragen).
  - Phase-5- und Phase-6-Browser-Fixes eingearbeitet: `[hidden] { display: none !important; }`, Rechenweg-String-Normalisierung (`solution_steps`), null-sicheres SW-Update (`dailyGoalSelect`), konsistentes Themen-Pinning in Karten & Quiz.
  - Qualitaet & Security: `6 passed` in `tests/test_public_pwa.py` (inkl. `node`-Tests fuer `sm2.js`), Delta-Security-Audit `FREIGABE`, Live-Re-Check Desktop (`1280x800`) & Mobile (`390x844`) ohne Konsolenfehler und ohne horizontalen Ueberlauf.
