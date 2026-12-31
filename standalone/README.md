# ALPENFLUG – Single-File-Paket

Dieser Ordner enthält die komplette App in **einer einzigen HTML-Datei** plus den dazugehörigen Server:

| Datei | Beschreibung |
|---|---|
| `alpenflug.html` | Gesamte App (HTML + CSS + JS + Favicon inline, ca. 1,8 MB). Kann direkt im Browser geöffnet werden – Singleplayer funktioniert ohne Server. |
| `index.html` | Identische Kopie von `alpenflug.html` für Webhosting (Dateiname `index.html` wird beim Aufruf der Domain automatisch geladen). |
| `ionos-webhosting.zip` | Fertiges Upload-Paket für IONOS Webhosting (enthält `index.html` im Root). |
| `server.mjs` | Einzelne ausführbare Server-Datei (Express, WebSocket-Multiplayer, Gemini-Chat, Wetter-Proxy, Economy) – alle Abhängigkeiten sind eingebündelt, **kein `npm install` nötig**. |

## Starten

```bash
node standalone/server.mjs
```

Danach öffnen: `http://localhost:3000`

- Port ändern: `PORT=8080 node standalone/server.mjs`
- Optional für KI-Chat: `GEMINI_API_KEY=... node standalone/server.mjs`
- Optional für Live-Wetter: `GOOGLE_MAPS_API_KEY=... node standalone/server.mjs`

## Enthaltene Server-Endpunkte

- `GET /` – liefert `alpenflug.html`
- `GET /api/health` – Statusprüfung
- `POST /api/chat` – KI-Fluglotse / Fluglehrer / ATIS (Gemini)
- `GET /api/weather?lat=..&lng=..` – Google-Wetter-Proxy
- `WS /ws` – Echtzeit-Multiplayer inkl. Economy, Freigaben, Chat, Sabotage, Flares

## Veröffentlichen auf IONOS

### Variante A – IONOS Webhosting (statisch, empfohlen für Singleplayer)
1. `ionos-webhosting.zip` herunterladen und entpacken (enthält `index.html`, `og-image.png`, Icons und Manifest).
2. Alle Dateien daraus im IONOS Webspace-Explorer / per FTP in das Web-Root-Verzeichnis hochladen.
3. **Domain in `index.html` eintragen:** `https://DEINE-DOMAIN.de/` durch die eigene Domain ersetzen
   (für `canonical`, `og:url`, `og:image`, `twitter:image`), damit Social-Media-Vorschauen funktionieren.
4. Domain aufrufen – die App läuft vollständig im Browser (Singleplayer, alle Flugzeuge, Missionen, Economy lokal).
   Multiplayer, KI-Chat und Live-Wetter benötigen den Node-Server (Variante B).

### Variante B – IONOS mit Node.js (voller Funktionsumfang)
1. `server.mjs` und `alpenflug.html` (oder `index.html`) in ein Verzeichnis hochladen.
2. Starten: `node standalone/server.mjs` (bzw. `node server.mjs`, falls beides im selben Ordner liegt).
3. `PORT` wird über die Umgebungsvariable gesetzt (Standard: 3000).

## Neu bauen

```bash
npm install --legacy-peer-deps
npm run build:standalone
```
