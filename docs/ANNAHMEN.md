# ANNAHMEN: IHK Lern-Hub v2 (Public PWA)

1. Lerninhalte werden ausschliesslich ueber den privaten Allowlist-Exporter (`--export-public`) als `public_bundle.json` erzeugt und vor dem Schreiben vom Privacy-Gate geprueft.
2. Lernfortschritt bleibt vollstaendig lokal im Geraet (`localStorage`) und laesst sich per JSON-Export/Import verlustfrei zwischen PC und Smartphone zusammenfuehren.
3. GitHub Pages liefert die App unter dem Subpath `/lernhub/` ueber HTTPS aus; alle Pfade in `manifest.json`, `sw.js` und `app.js` sind daher relativ (`./`).
