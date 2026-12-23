# DTime

Arbeitszeiterfassung für das Handwerk, mit Schlechtwetter für Dachdecker. DTime läuft auf dem iPhone wie eine App, auch ohne Empfang. Es gibt kein Konto, keine Werbung und kein Tracking.

**Deine Arbeitszeiten bleiben nur auf deinem iPhone.** Sie werden nie zu GitHub oder an einen anderen Server geschickt.

## DTime auf dem iPhone einrichten

1. Öffne die Adresse deiner App in **Safari**: `https://<name>.github.io/<repo>/`
2. Tippe auf **Teilen** (Quadrat mit Pfeil nach oben). Je nach iOS-Version steckt es hinter den drei Punkten.
3. Wähle **Zum Home-Bildschirm**. Siehst du den Schalter „Als Web-App öffnen“, lass ihn an. Tippe dann auf **Hinzufügen**.
4. Öffne DTime ab jetzt **nur noch über das Symbol auf dem Home-Bildschirm**. Safari und die App auf dem Home-Bildschirm können getrennte Daten haben.
5. Öffne die App einmal mit Internet. Danach startet sie auch im Flugmodus.
6. Trage unter **Einstellungen** deinen Namen und deine Sollstunden ein. Sommer und Winter kannst du nach KW oder Datum abgrenzen, auch gemischt.

## Sicherung erstellen

Geht das iPhone verloren oder löschst du die App vom Home-Bildschirm, sind die Zeiten ohne Sicherung weg. DTime erinnert dich deshalb beim Öffnen, sobald die letzte Sicherung älter als 7 Tage ist. **Später** verschiebt den Hinweis auf den nächsten Tag.

1. **Einstellungen**, dann **Sicherung erstellen**.
2. **Sichern oder senden** antippen und zum Beispiel **In Dateien sichern** (iCloud Drive) wählen.

Zum Zurückholen tippst du auf **Sicherung wiederherstellen** und wählst die Datei aus. DTime zeigt dir vorher, was darin steht. **Zusammenführen** ergänzt deine jetzigen Daten, **Ersetzen** löscht sie und übernimmt nur die Sicherung.

## Eigene Kopie veröffentlichen

Du brauchst ein kostenloses Konto bei [github.com](https://github.com).

### 1. Repository anlegen

1. Klicke auf GitHub oben rechts auf **+** und dann auf **New repository**.
2. Gib einen Namen ein, zum Beispiel `dtime`.
3. Wähle **Public**. GitHub Pages ist im kostenlosen Tarif nur für öffentliche Repositories verfügbar. Sichtbar ist dann der Programmcode, nicht deine Arbeitszeit.
4. Klicke auf **Create repository**.

### 2. GitHub Pages einschalten

1. Öffne im Repository **Settings**, dann links **Pages**.
2. Wähle bei **Source** den Eintrag **GitHub Actions**.

### 3. Dateien hochladen

1. Klicke im Repository auf **uploading an existing file** oder auf **Add file**, dann **Upload files**.
2. Ziehe alles aus dem Projektordner in das Fenster, **außer** den Ordnern `node_modules`, `dist` und `test-results`. Der Ordner `.github` muss dabei sein, er sorgt für die Veröffentlichung.
3. Klicke auf **Commit changes**.

### 4. Warten und öffnen

Unter **Actions** siehst du den Ablauf „DTime testen und veröffentlichen“. Er prüft die App und stellt sie danach online. Mit grünem Haken ist sie unter `https://<name>.github.io/<repo>/` erreichbar. Schlägt ein Test fehl, bleibt die bisherige Version online.

**Ohne automatischen Ablauf:** Lade nur den *Inhalt* des Ordners `dist` hoch und wähle bei Pages **Deploy from a branch**, `main`, `/ (root)`.

### Neue Version

Lade geänderte Dateien genauso hoch. Die App zeigt dann „Neue Version verfügbar“ und lädt sie erst, wenn du auf **Aktualisieren** tippst. Deine Daten bleiben erhalten.

## So rechnet DTime

| Fall | Ergebnis |
|---|---|
| Netto-Arbeitszeit | Summe der Arbeitsblöcke minus Pausen, minutengenau nach der angezeigten Uhrzeit |
| Überstunden | Netto plus angerechnete Abwesenheit minus Tagessoll |
| Krank, Urlaub, Feiertag, Schlechtwetter | Tagessoll wird angerechnet, 0 Überstunden |
| Rest Schlechtwetter | Nur die fehlende Zeit bis zum Soll, 0 Überstunden |
| Halber Feiertag oder halber Urlaub | Die Hälfte des Solls wird angerechnet, die andere Hälfte arbeitest du. Zählt als 0,5 Tage |
| Halber Feiertag mit halbem Urlaub | Ganzer Tag frei, 0,5 Urlaubstage werden abgezogen |
| Arbeit an Feiertag oder freiem Wochenende | Zählt vollständig als Überstunden |
| Krank oder Urlaub nach angefangener Arbeit | Nur der Rest bis zum Soll wird angerechnet |
| Überstunden als Freizeit | Gehen einmal vom Stand ab, der Tag bleibt bei 0 |
| Heute | Erzeugt bis Mitternacht keine Minusstunden |
| Vergangener Arbeitstag ohne Eintrag | „Eintrag fehlt“, keine Minusstunden |
| Schicht über Mitternacht | Zählt zum Tag, an dem sie begonnen hat |

## Für Entwickler

```
npm ci
npm run dev                          # Entwicklung
npm test                             # Tests der Rechenlogik, Speicherung und Exporte
npm run build                        # fertige Version in dist/
npx playwright install webkit chromium
npm run test:e2e                     # Abläufe in iPhone-Größe, benötigt vorher den Build
node scripts/serve.mjs               # dist/ unter http://localhost:4173/dtime/ ansehen
```

- `src/core` enthält die gesamte Berechnung ohne Oberfläche, `src/data` die Speicherung in IndexedDB, `src/ui` die Oberfläche und `src/pdf` den Stundennachweis.
- Neue Datenbankversionen werden in `src/data/db.ts` an `MIGRATIONS` angehängt. Bestehende Schritte nie ändern.
- `node scripts/live-check.mjs https://<name>.github.io/<repo>/` prüft die veröffentlichte Seite, auch ohne Netz (nutzt Edge).
- Mit `DTIME_CHANNEL=msedge` nutzen die Abläufe das installierte Edge statt des heruntergeladenen Chromium.
- Schrift: [Barlow](https://github.com/jpt/barlow), SIL Open Font License, siehe `src/fonts/LICENSE-Barlow.txt`.
