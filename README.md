# IHK Lern-Hub (Offline-First PWA)

Moderne, 100 % offline-faehige Lern-App fuer IT-Systemelektroniker (IHK AP1/AP2 & Lernfelder) auf Smartphone und Desktop.

## Funktionen
- **Heute:** Faellige SM-2-Karten, Fokus-Fach, Lern-Streak und 1-Klick-Start.
- **Karten (SM-2 Spaced Repetition):** 3D-Flip-Karteikarten mit 4 Bewertungsstufen (`Nochmal`, `Schwer`, `Gut`, `Leicht`), Tastatur-Shortcuts (`Space`, `1-4`) und sofortiger Wiederholung in der laufenden Session bei `Nochmal`.
- **Quiz (Multiple Choice):** A-D mit zufaelliger Reihenfolge (Fisher-Yates-Shuffle), Single- und Multi-Choice-Support, Sofort-Feedback mit Erklaerung und typischer Pruefungsfalle.
- **Haeppchen:** Aktive Lernmethode (Einstiegsfrage -> Aufdecken mit Erklaerung, Merk-Struktur und Pruefungsformulierung -> "Sitzt -> Weiter").
- **Pruefung & Audio:** Zeitgesteuerte Uebungsklausur mit IHK-Notenschluessel (`1-6`), Kopfrechen-Hinweis sowie Audio-Walk-Mode per Browser-Sprachausgabe (`speechSynthesis`).
- **Offline & Backup:** 100 % ohne externe CDNs, komplett offline per Service Worker nutzbar, Tag/Nacht-Modus, ADHS-Fokus-Filter und verlustfreier JSON-Export/Import fuer Geraetewechsel.

## Qualitaet & Tests
```bash
pytest -v
```
Prueft PWA-Paritaet (`frontend/` == Root), komplettes Privacy-Gate, Zero-CDN, Zero-Dash, Subpath-Manifest/SW und fuehrt echte SM-2-Unit-Tests ueber Node.js (`sm2.js`) aus.
