# Anleitung: Hosting und Installation

## 1. Auf GitHub Pages veröffentlichen (einmalig)
0. Git installieren (falls `git --version` einen Fehler meldet), danach PowerShell neu öffnen:
```powershell
winget install --id Git.Git -e
```
   Einmalig Name und E-Mail für Commits setzen: `git config --global user.name "Name"` und `git config --global user.email "mail@example.com"`. Beim ersten `git push` öffnet sich ein Browserfenster zur GitHub-Anmeldung.
1. Auf github.com ein neues Repository anlegen (z. B. `japanisch`). Öffentlich ist nötig, sofern du keinen bezahlten Plan hast. Es liegen keine Schlüssel im Code; dein ElevenLabs-Key liegt nur auf dem Gerät.
2. Im Projektordner in PowerShell:
```powershell
git init
git add .
git commit -m "Japanisch-PWA"
git branch -M main
git remote add origin https://github.com/<DEIN-NAME>/japanisch.git
git push -u origin main
```
   `PLAN.md`, `CLAUDE.md` und `ANLEITUNG.md` dürfen mit hochgeladen werden; sie stören nicht.
3. Im Repository: **Settings → Pages → Source: Deploy from a branch → Branch `main`, Ordner `/ (root)`** → Save.
4. Nach etwa einer Minute ist die App unter `https://<DEIN-NAME>.github.io/japanisch/` erreichbar. Alle Pfade sind relativ, ein Unterordner in der URL ist also kein Problem.

## 2. Auf Android installieren
1. Die Adresse in **Chrome** öffnen und einmal komplett laden (der Service Worker lädt dabei alle Inhalte vor).
2. Menü ⋮ → **App installieren** (oder „Zum Startbildschirm hinzufügen“).
3. Danach startet die App ohne Adressleiste und funktioniert offline.
4. Einstellungen in der App: ElevenLabs-Key und Stimme eintragen, „Heutige Karten vorladen“ im WLAN ausführen. Mikrofon-Erlaubnis bei der ersten Sprechkarte bestätigen.

## 3. Updates einspielen
1. Dateien ändern und in `config.js` die `version` erhöhen (sonst bleibt der Cache-first-Service-Worker bei der alten Fassung).
2. Veröffentlichen:
```powershell
git add .
git commit -m "Update"
git push
```
3. In der App erscheint nach dem nächsten Öffnen „Update verfügbar“ → **Neu laden**. Lernstand bleibt erhalten (liegt in IndexedDB).
4. Neue JS-Dateien müssen in `sw.js` (`SHELL`) eingetragen werden; neue Datenpakete nur in `data/index.json`.

## 4. Sicherung
Einstellungen → Backup exportieren (JSON, ohne API-Key und Audio). Vor Gerätewechsel oder App-Deinstallation exportieren, nach Neuinstallation importieren. Daten der installierten App und die im Browser-Tab sind derselbe Speicher (gleiche Adresse).

## 5. Fehlersuche
- **Alte Fassung bleibt**: Version erhöht? Sonst Chrome → ⋮ → Einstellungen → Websiteeinstellungen → Speicher der Seite löschen (löscht auch den Lernstand; vorher Backup!).
- **Kein Ton / Stimme klingt roboterhaft**: Key oder voice_id fehlt, es läuft der Browser-Fallback.
- **Spracherkennung reagiert nicht**: Mikrofon-Erlaubnis für die Seite prüfen; Chrome braucht Internet für die Erkennung. Ohne Mikro gibt es „Ohne Mikro aufdecken“ (Selbstbewertung).
- **Lokal testen**: `python -m http.server 8765` im Projektordner, dann `http://localhost:8765`.
