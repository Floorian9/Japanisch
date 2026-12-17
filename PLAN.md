# Japanisch-PWA – Plan (Block 0)

## 1 Annahmen
- Vorkenntnisse: keine (Kana-Kurs mit Einstufungstest zum Überspringen). 20 Min/Tag. Zielgerät: Android + Chrome.
- Ziel ≈ N4, Schwerpunkt Hören und Sprechen. Inhalte erstellt von Claude: Eine offizielle JLPT-Wortliste gibt es seit 2010 nicht mehr, die Häufigkeit ist geschätzt. Unsichere Einträge: `u=1`.

## 2 Architektur
- Vanilla JS als ES-Module (`<script type="module">`), kein Build, kein Framework. Hash-Router (`#/review`, `#/kana` …), Mini-Helfer `h()` für DOM.
- Inhalte: `/data/*.json`, Paketliste in `data/index.json`, Laden pro Paket bei Bedarf.
- Service Worker: precacht App-Shell + alle JSON (cache-first, versioniert über `config.js` → Hinweis „Update verfügbar“).
- IndexedDB `jp`, Stores: `cards` (SRS-Zustand), `log` (Bewertungen), `audio` (Blob + Zeichenzahl), `kv` (Einstellungen, Streak, Freischaltungen, API-Key).
- Backup: JSON-Export/Import von `cards`, `log`, `kv` (ohne Audio und ohne API-Key).
- Schrift: Systemschrift (Noto Sans CJK JP). Japanischer Text immer mit `lang="ja"`, sonst wählt Android chinesische Glyphenformen. Kein Webfont.
- Dark Mode (System + Schalter), Touch-Ziele ≥ 48 px, Mobile-first.

## 3 Dateistruktur
```
index.html  manifest.webmanifest  sw.js
config.js            voice_id, TTS-Modell, App-Version (nie der Key)
css/app.css
icons/               192/512 px, maskable
js/app.js            Start, Router, Navigation
js/ui.js             h(), wiederverwendbare Komponenten
js/db.js             IndexedDB-Wrapper, Backup
js/srs.js            FSRS
js/plan.js           Tagesplan, Streak, Statistik, Problemkarten
js/ja.js             Furigana-Parser, Kana↔Romaji, Normalisierung, Vergleich
js/tts.js            ElevenLabs, Audio-Cache, speechSynthesis-Fallback
js/speech.js         Spracherkennung, Aufnahme, Shadowing
js/views/            home, review, kana, vocab, kanji, grammar, dialog, stats, settings
data/index.json      {"v":1,"p":[{"id":"vocab-01","ty":"vocab","f":"vocab/01.json","t":"Basis 1","n":175}]}
data/kana.json  data/minpairs.json  data/strokes/
data/vocab/  data/kanji/  data/grammar/  data/dialogs/  data/drills/
```

## 4 Datenformate
**Furigana-Markup (überall gleich):** `{駅|えき}はどこですか。`
- `{Kanji|Lesung}` → Ruby. Text außerhalb der Klammern ist Kana bzw. Satzzeichen.
- `{は|わ}`, `{へ|え}`: Kana mit abweichender Aussprache → keine Ruby, die Lesung gilt für Romaji und Sprechvergleich.
- Daraus abgeleitet: Kana-Lesung, Romaji (Hepburn, lange Vokale mit Makron: tōkyō), Tokens für den Sprechvergleich.

**Vokabeln** `data/vocab/NN.json`:
```json
{"f":["id","jp","de","t","r","ex","exDe","u"],
 "d":[["w0001","{駅|えき}","Bahnhof","bahn",120,"{駅|えき}{は|わ}どこですか。","Wo ist der Bahnhof?",0]]}
```
t = Thema, r = Häufigkeitsrang, u = unsicher.

**Kanji** `data/kanji/NN.json`: `["k001","駅","エキ","","Bahnhof","Merkhilfe …","{駅員|えきいん} Bahnhofspersonal、{駅前|えきまえ} vor dem Bahnhof",0]`
(id, Kanji, On, Kun, Bedeutung, Merkhilfe, Beispielwörter, u)

**Grammatik** `data/grammar/n5-NN.json` (Objekte, kurze Schlüssel):
```json
{"id":"g001","lv":5,"t":"〜は〜です","e":"Kurzerklärung","x":[["{私|わたし}{は|わ}{学生|がくせい}です。","Ich bin Student."]],
 "q":[["c","{私|わたし}{は|わ}{学生|がくせい}＿。",["です","を","で"],0],["o",["{私|わたし}{は|わ}","{学生|がくせい}","です"],"Ich bin Student."]],"u":0}
```
q: `c` = Lückentext (Optionen, Index der Lösung), `o` = Bausteine ordnen.

**Dialoge** `data/dialogs/<situation>.json`:
```json
{"id":"d001","s":"konbini","t":"An der Kasse","r":{"A":"Kassierer/in","B":"du"},
 "l":[["A","いらっしゃいませ。","Willkommen!"],["B","{袋|ふくろ}{は|わ}{大丈夫|だいじょうぶ}です。","Ich brauche keine Tüte."]],
 "n":["大丈夫です = höfliches „Nein, danke“"],"c":[[1,"umgangssprachliche Variante"]],"k":"Kulturhinweis","u":0}
```

**Karten** (IndexedDB `cards`): `{id:"w0001:h", due, s, d, st, reps, laps, last, leech}`
Kartentypen: `h` Hören (Audio → Bedeutung), `s` Sprechen (Deutsch → Japanisch sagen), `l` Lesen (Kanji → Bedeutung/Lesung).
Log: `{ts, id, g, ms}` (Bewertung, Dauer → Minutenziel und Statistik).

## 5 Lernmechanik
- **FSRS** (aktuelle Version, Standardparameter, Zielretention 90 % einstellbar), eigene kleine Implementierung. 4 Bewertungsstufen.
- **Kartenfolge:** Wörter starten als `h`. Ab einer Stabilität von ≥ 7 Tagen kommt `s` dazu. Kanji: `l`. Sätze aus Dialogen: `h` + `s`.
- **Sprechkarten:** Bewertung wird aus dem Ähnlichkeitswert vorgeschlagen (≥ 0,9 Gut, ≥ 0,7 Schwer, sonst Nochmal) und lässt sich überschreiben.
- **Tagesplan:** fällige Wiederholungen → neue Karten (Standard 10) → 1 Mini-Lektion (Grammatik oder Dialog) → 2 Min Shadowing. Tagesziel in Minuten oder Karten. Der Streak zählt bei erreichtem Tagesziel.
- **Problemkarten:** ab 4 Fehlern markiert, eigene Übungsrunde.
- **Romaji automatisch:** sichtbar, solange Hiragana und Katakana < 80 % beherrscht sind oder die Karte < 3 Wiederholungen hat.
- **Furigana:** an / nur unbekannte Kanji (Kanji-Karte mit Stabilität < 21 Tagen) / aus. Romaji getrennt schaltbar.
- **Hörübungen:** Audio → Bedeutung (4 Optionen, Ablenker aus demselben Thema). Diktat: Kana-Kacheln antippen (keine japanische Tastatur nötig) oder tippen mit Gboard-Japanisch.

## 6 Didaktik
- Hören zuerst: Jede Karte beginnt mit Audio. Die Schrift ist Hilfe, nicht der Ausgangspunkt.
- Phase 1 (≈ 3 Wochen): Hiragana + 50 Survival-Sätze mit Romaji. Phase 2: Katakana, Wortschatz nach Thema und Häufigkeit, N5-Grammatik im Wechsel mit Dialogen, die genau diese Grammatik nutzen. Phase 3: N4 und Kanji für Schilder, Speisekarten und Bahnhof.
- Dialoge als Missionen: anhören → mitlesen → Shadowing → Rollenspiel (du sprichst B) → Sätze als Karten übernehmen.
- Höflich (です/ます) zuerst, die Umgangssprache wird in jedem Dialog als Vergleich gezeigt.
- Umfang: 10 neue Karten/Tag ≈ 20 Min mit Wiederholungen → ~1.500 Wörter in ~5 Monaten. Wird über die Statistik nachjustiert.

## 7 Audio (ElevenLabs)
- Key nur lokal in IndexedDB. Empfehlung: einen eigenen Key nur mit Text-to-Speech-Recht und Credit-Limit anlegen.
- Cache-Schlüssel = Hash(voice_id + Modell + Text). mp3 mit niedriger Bitrate. 0,75× über `playbackRate` (Tonhöhe bleibt).
- „Lektion vorladen“: zeigt vorher die Zeichenzahl aller noch nicht gecachten Texte an.
- Fallback ohne Key oder Netz: `speechSynthesis` mit ja-JP-Stimme.
- Ganzer Kurs grob ≈ 50.000 Zeichen. Die Modellwahl fällt in Block 4 (Tendenz: Qualität vor Latenz, weil gecacht wird). Ob der direkte Browser-Aufruf (CORS) klappt, prüfe ich in Block 4.

## 8 Sprechen
- `SpeechRecognition` mit ja-JP, `maxAlternatives = 5`, Zwischenergebnisse live anzeigen.
- Vergleich ohne Wörterbuch: Der Zielsatz ist eine Tokenfolge, jedes Token gilt als Schrift **oder** Lesung. Erkanntes wird normalisiert (Katakana → Hiragana, Satzzeichen und Leerzeichen weg). Danach Levenshtein-Ausrichtung mit Token-Alternativen → Score 0–1 → Abweichungen farbig markiert. Gewertet wird die beste Alternative.
- Shadowing: Zeile abspielen und gleichzeitig aufnehmen. Danach Vorlage und eigene Aufnahme direkt nacheinander anhören.
- Aufnahmen per MediaRecorder bleiben nur temporär (nicht im Backup). Fallback: Selbstbewertung.

## 9 Bekannte Einschränkungen
- Die Spracherkennung läuft in Chrome meist über Google-Server → Internet nötig. Sie prüft Verständlichkeit, nicht den Tonhöhenakzent, und ist teils großzügig.
- Strichfolge: KanjiVG-Daten (CC BY-SA 3.0). Download in Block 3 erst nach Rückfrage, Quellenangabe in der App. Die Nachzeichen-Prüfung ist tolerant (Strichzahl, Richtung, grobe Lage) und kein Handschrift-Erkenner.
- iPhone ist nicht Ziel. Die Spracherkennung ist dort unzuverlässig.
- Der Inhalt ist der größte Posten beim Nutzungslimit: ~2.000 Wörter ≈ 12 Antworten, Kanji 2, Grammatik ~6–8, Dialoge ~4.

## 10 Zusatzfunktionen (freigegeben: 1, 2, 5 – abgelehnt: 3, 4)
1. **Minimalpaare** → Block 6. `data/minpairs.json`: `[["おばさん","おばあさん","Tante","Großmutter","lang"]]` (A, B, de A, de B, Kategorie: lang / っ / ん / ら …). Ein Wort hören → A oder B wählen. Optional auch nachsprechen.
2. **Antwort-Drill „Was sagst du?“** → Block 5. `data/drills/NN.json`:
   `{"id":"a001","s":"konbini","p":"お{弁当|べんとう}、{温|あたた}めますか？","pDe":"Soll ich das Bento aufwärmen?","a":["はい、お{願|ねが}いします。","いいえ、{大丈夫|だいじょうぶ}です。"],"u":0}`
   Frage hören (Text ausgeblendet), frei antworten. Der Vergleich läuft gegen alle Antworten in `a`, der beste Wert zählt. Wird als SRS-Karte `a001:s` geführt.
5. **Satz → Karte** → Block 6. Eine Dialogzeile antippen → legt die Karten `d001.1:h` und `d001.1:s` an (Inhalts-ID = Dialog-ID + Zeilenindex).

## 11 Blöcke, Modelle, Aufwand (jeweils neuer Chat)
| Block | Modell | Aufwand |
|---|---|---|
| 0 Plan | Opus | – |
| 1 Grundgerüst | Sonnet | Mittel |
| 2 SRS, Tagesplan, Statistik | Opus | Hoch |
| 3 Kana-Kurs | Sonnet | Mittel |
| 3b Starter-Paket (50 Survival-Sätze + 150 Wörter), damit du früh lernen kannst | Opus | Mittel |
| 4 Audio / ElevenLabs | Sonnet | Mittel |
| 5 Sprechen, Shadowing, Antwort-Drill | Opus | Hoch |
| 6 Grammatik- und Dialogmodul, Minimalpaare, Satz → Karte (Code) | Sonnet | Mittel |
| 7 Inhalte: Grammatik, Dialoge, Antwort-Drills, Minimalpaare | Opus | Mittel |
| 7 Inhalte: Wortschatz, Kanji | Sonnet (unsichere Einträge markiert) | Mittel |
| 8 Feinschliff, Hosting, Installation | Sonnet | Mittel (reine Anleitung: Niedrig) |

Nie Xhigh/Max: verbraucht viel Limit, bringt hier kaum etwas.
