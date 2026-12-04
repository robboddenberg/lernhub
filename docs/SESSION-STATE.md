# SESSION-STATE: IHK Lern-Hub (Public PWA)

- **Stand:** 2026-12-04
- **Version:** v2.2.0 (Betrieb vs. Schule Trennung, `Betrieb_ET`, Herkunfts-Badges & Pool-Filter, `11` Faecher / `69` Themen / `198` Fragen, Live-Browser-verifiziert)
- **Live-URL:** `https://robboddenberg.github.io/lernhub/`
- **Erledigt:**
  - Neues Betriebsfach `Betrieb_ET` (`MOD01`, `14` Themen `BETR-01` bis `BETR-14`, `42/42` MC-Fragen inkl. 8 IHK-ET-Grundlagen-Ergaenzungen) integriert -> jetzt **`11` Faecher, `69` Themen/Haeppchen, `198/198` MC-Fragen** (`54` automatische IHK-Langzeit-Themen / `146` Langzeit-Fragen).
  - Durchgaengiges Herkunfts-Schema (`origin`: `"betrieb"` | `"schule"`, `origin_label`: `"Betrieb"` | `"Schule"`) im Bundle, dauerhaft sichtbare `Betrieb`- (Petrol/Teal) und `Schule`-Badges auf Fachkarten, Karteikarten, Quizfragen, Haeppchen, Formelsammlung und Pruefungsaufgaben sowie 3-Wege-Filter (`Alle` | `Schule` | `Betrieb`) in allen Tabs.
  - Phase-B4-Abnahme & Fixes: `adversarial-security-audit` (`FREIGABE`, `0 confirmed`, `0 needs_validation`); Live-Browser-Check Desktop (`1280x800`) & Mobile (`390x844`) ohne Konsolenfehler und ohne horizontalen Ueberlauf; 2 gefundene UI-Bugs (`stripStepPrefixHtml` gegen doppelte Rechenweg-Nummerierung & Scope-Sync Karten/Quiz bei `IHK-Pruefungspool`) behoben und live nachverifiziert.
  - Qualitaet & Dual-Spiegelung: `7 passed` in `tests/test_public_pwa.py` (inkl. `node`-Tests fuer `sm2.js`, Paritaet Frontend <-> Root, Zero-CDN, Zero-Dashes & Privacy-Gate); `sw.js` Cache `lernhub-v2-b6c97ed4`.
