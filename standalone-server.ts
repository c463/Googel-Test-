import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI } from '@google/genai';
import {
  DEFAULT_AD_TARIFFS,
  DEFAULT_LANDING_FEE_EUR,
  ECONOMY_GOAL_EUR,
  STARTING_MONEY_EUR,
  computeAdIncomePerTick,
  computeLandingPayout,
  computeManagerFineCommission,
  computeManagerLandingFeeIncome,
  computeStandings,
  sanitizeTariffInput,
} from './src/game/economy.ts';
import type { AdTariff, AircraftId, ClearanceKind, ClearanceRequest, PlayerRole } from './src/game/types.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Shared Gemini SDK client (server-side only, Interactions API)
const geminiApiKey = process.env.GEMINI_API_KEY;
const ai = geminiApiKey
  ? new GoogleGenAI({
      apiKey: geminiApiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

const app = express();

app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  next();
});

app.use(express.json({ limit: '1mb' }));

const apiBuckets = new Map<string, { count: number; resetAt: number }>();
function apiRateLimit(maxPerMinute: number) {
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const ip = String(req.ip || req.socket.remoteAddress || 'unknown');
    const key = `${ip}:${req.path}`;
    const now = Date.now();
    const bucket = apiBuckets.get(key);
    if (!bucket || now >= bucket.resetAt) {
      apiBuckets.set(key, { count: 1, resetAt: now + 60_000 });
      return next();
    }
    if (bucket.count >= maxPerMinute) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))));
      res.status(429).json({ error: 'Zu viele Anfragen. Bitte warte kurz.' });
      return;
    }
    bucket.count++;
    next();
  };
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

// Persona configs for multi-turn German aviation chatbot (Interactions API)
type AtcPersona = 'tower' | 'instructor' | 'atis';

const PERSONA_CONFIG: Record<
  AtcPersona,
  { model: string; thinkingLevel: 'low' | 'minimal'; instruction: string }
> = {
  tower: {
    model: 'gemini-helium',
    thinkingLevel: 'low',
    instruction:
      'Du bist der Fluglotse am Tower Innsbruck (LOWI, "Innsbruck Tower", Frequenz 120.100 MHz). ' +
      'Antworte immer auf Deutsch, knapp, realistisch und professionell im Funksprechstil. ' +
      'Nutze die übermittelten Live-Flugdaten (Höhe, Geschwindigkeit, Steuerkurs, Klappen, Fahrwerk, Position) für präzise Freigaben, Windhinweise und Platzrunden-Anweisungen. ' +
      'Beziehe dich auf Piste 08/26 (2000 m, Ost-West-Ausrichtung). Halte Antworten prägnant (2-4 Sätze).',
  },
  instructor: {
    model: 'gemini-helium',
    thinkingLevel: 'low',
    instruction:
      'Du bist ein erfahrener deutscher Fluglehrer und Co-Pilot für den Simulator ALPENFLUG. ' +
      'Erkläre aerodynamische Zusammenhänge (Auftrieb, Strömungsabriss, Klappen, Bodeneffekt, Landeanflug, Seitenwindtechnik) leicht verständlich und praxisnah. ' +
      'Analysiere die aktuellen Telemetriedaten des Piloten und gib konkrete nächste Tipps. Maximal 4-5 klare Sätze auf Deutsch.',
  },
  atis: {
    model: 'gemini-3.5-flash-lite',
    thinkingLevel: 'minimal',
    instruction:
      'Du bist der automatische ATIS- & Schnell-Checklisten-Dienst für Innsbruck (LOWI). ' +
      'Liefere extrem kompakte, sofort lesbare Funk-Checklisten oder Wetter-/Anflugbriefings auf Deutsch mit klaren Stichpunkten (max. 4 kurze Zeilen).',
  },
};

interface ChatHistoryItem {
  role: 'user' | 'assistant';
  text: string;
}

app.post('/api/chat', apiRateLimit(12), async (req, res) => {
  if (!ai) {
    res.status(503).json({
      error: 'GEMINI_API_KEY ist auf dem Server nicht konfiguriert. Bitte prüfe die Secrets-Einstellungen.',
    });
    return;
  }

  try {
    const body = req.body ?? {};
    const personaRaw = String(body.persona || 'tower');
    const persona: AtcPersona =
      personaRaw === 'instructor' || personaRaw === 'atis' ? personaRaw : 'tower';
    const message = String(body.message || '').trim().slice(0, 1200);
    if (!message) {
      res.status(400).json({ error: 'Leere Nachricht.' });
      return;
    }

    const history: ChatHistoryItem[] = Array.isArray(body.history)
      ? body.history
          .slice(-10)
          .filter(
            (m: unknown): m is ChatHistoryItem =>
              typeof m === 'object' &&
              m !== null &&
              ((m as ChatHistoryItem).role === 'user' || (m as ChatHistoryItem).role === 'assistant') &&
              typeof (m as ChatHistoryItem).text === 'string'
          )
          .map((m: ChatHistoryItem) => ({
            role: m.role,
            text: m.text.slice(0, 1200),
          }))
      : [];

    const telemetry = typeof body.telemetry === 'object' && body.telemetry !== null ? body.telemetry : null;
    const telemetryLine = telemetry
      ? `[Live-Telemetrie: Flugzeug=${String(telemetry.aircraft || '-')}, Höhe=${Math.round(Number(telemetry.altitudeFt || 0))} ft MSL / ${Math.round(Number(telemetry.aglM || 0))} m AGL, IAS=${Math.round(Number(telemetry.iasKt || 0))} kt, Kurs=${Math.round(Number(telemetry.headingDeg || 0))}°, VS=${Math.round(Number(telemetry.verticalSpeedFpm || 0))} fpm, Schub=${Math.round(Number(telemetry.throttle || 0) * 100)}%, Klappen=${Math.round(Number(telemetry.flaps || 0) * 100)}%, Fahrwerk=${telemetry.gearDown ? 'ausgefahren' : 'eingefahren'}, Autopilot=${telemetry.autopilot ? 'EIN' : 'AUS'}, Piste=${String(telemetry.activeRunway || '08')} (${Number(telemetry.distNm || 0).toFixed(1)} NM, GS=${Number(telemetry.glideslopeDeg || 0).toFixed(1)}°), Status=${telemetry.onGround ? 'am Boden' : 'im Flug'}${telemetry.stallWarning ? ', STALL-WARNUNG' : ''}${telemetry.nearestTraffic ? `, Nahverkehr=${String(telemetry.nearestTraffic)}` : ''}, Position=${Number(telemetry.lat || 47.2602).toFixed(4)}N/${Number(telemetry.lng || 11.344).toFixed(4)}E, Wind=${Math.round(Number(telemetry.windSpeedMs || 0) * 1.94384)} kt aus ${Math.round(Number(telemetry.windDirDeg || 0))}°]`
      : '';

    const cfg = PERSONA_CONFIG[persona];

    // Stateless multi-turn step replay (store: false)
    const inputSteps: Array<
      | { type: 'user_input'; content: Array<{ type: 'text'; text: string }> }
      | { type: 'model_output'; content: Array<{ type: 'text'; text: string }> }
    > = [];

    for (const h of history) {
      if (h.role === 'user') {
        inputSteps.push({ type: 'user_input', content: [{ type: 'text', text: h.text }] });
      } else {
        inputSteps.push({ type: 'model_output', content: [{ type: 'text', text: h.text }] });
      }
    }

    const userPrompt = telemetryLine ? `${telemetryLine}\n${message}` : message;
    inputSteps.push({ type: 'user_input', content: [{ type: 'text', text: userPrompt }] });

    const interaction = await ai.interactions.create({
      model: cfg.model,
      input: inputSteps,
      system_instruction: cfg.instruction,
      generation_config: { thinking_level: cfg.thinkingLevel },
      store: false,
    });

    const reply = interaction.output_text?.trim();
    if (!reply) {
      res.status(502).json({ error: 'Keine Antwort von der Flugsicherung erhalten.' });
      return;
    }

    res.json({
      reply,
      model: cfg.model,
      persona,
    });
  } catch (err) {
    console.error('Gemini ATC error:', err);
    const msg = err instanceof Error ? err.message : 'Unbekannter Fehler';
    res.status(502).json({
      error: `Funkverbindung fehlgeschlagen: ${msg}`,
    });
  }
});

// Server-side proxy for Google Maps Weather API (avoids CORS trap)
app.get('/api/weather', apiRateLimit(30), async (req, res) => {
  const apiKey = process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY;
  if (!apiKey) {
    res.status(503).json({ error: 'Kein Google Maps API-Key auf dem Server verfügbar.' });
    return;
  }

  const lat = Number(req.query.lat ?? 47.2602);
  const lng = Number(req.query.lng ?? 11.344);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    res.status(400).json({ error: 'Ungültige Koordinaten.' });
    return;
  }

  try {
    const url = new URL('https://weather.googleapis.com/v1/currentConditions:lookup');
    url.searchParams.set('key', apiKey);
    url.searchParams.set('location.latitude', lat.toFixed(4));
    url.searchParams.set('location.longitude', lng.toFixed(4));
    url.searchParams.set('languageCode', 'de');

    const upstream = await fetch(url.toString(), { signal: AbortSignal.timeout(8000) });
    if (!upstream.ok) {
      const status = upstream.status;
      res.status(status === 429 ? 429 : 502).json({
        error:
          status === 429
            ? 'Google Maps Weather-Kontingent erreicht.'
            : `Live-Wetter momentan nicht verfügbar (HTTP ${status}).`,
      });
      return;
    }

    const data = await upstream.json();
    const windSpeedKmh = Number(data?.wind?.speed?.value ?? 0);
    const windSpeedUnit = String(data?.wind?.speed?.unit ?? 'KILOMETERS_PER_HOUR');
    const windSpeedMs =
      windSpeedUnit === 'MILES_PER_HOUR' ? windSpeedKmh * 0.44704 : windSpeedKmh / 3.6;
    const windDirDeg = Number(data?.wind?.direction?.degrees ?? 250);
    const temperatureC = Number(data?.temperature?.degrees ?? 15);
    const conditionText = String(data?.weatherCondition?.description?.text ?? 'Aktuelles Wetter');
    const turbulence = Math.min(1, Math.max(0.05, windSpeedMs / 16));

    res.json({
      windSpeedMs,
      windDirDeg,
      temperatureC,
      turbulence,
      conditionLabel: conditionText,
    });
  } catch (err) {
    console.error('Weather API proxy error:', err);
    res.status(502).json({ error: 'Fehler beim Abrufen der Live-Wetterdaten.' });
  }
});

// Create HTTP server for both Express & WebSocket Multiplayer
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

interface PlayerRecord {
  id: string;
  callsign: string;
  aircraft: AircraftId;
  color: string;
  room: string;
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  headingDeg: number;
  altitudeM: number;
  iasKt: number;
  throttle: number;
  gearDown: boolean;
  role: PlayerRole;
  money: number;
  updatedAt: number;
}

const PILOT_COLORS = [
  '#38bdf8',
  '#f59e0b',
  '#fb7185',
  '#34d399',
  '#a78bfa',
  '#f97316',
  '#22d3ee',
];

let nextPlayerNum = 1;
let nextMsgNum = 1;
const clients = new Map<WebSocket, { id: string; room: string; isAlive: boolean }>();
const players = new Map<string, PlayerRecord>();
const lastSabotageMs = new Map<string, number>();
const lastLandingRewardMs = new Map<string, number>();
const roomTariffs = new Map<string, AdTariff[]>();
const roomLandingFee = new Map<string, number>();
const roomClearances = new Map<string, ClearanceRequest[]>();

function ensureRoomEconomy(room: string): { tariffs: AdTariff[]; landingFee: number } {
  let tariffs = roomTariffs.get(room);
  if (!tariffs) {
    tariffs = DEFAULT_AD_TARIFFS.map((t) => ({ ...t }));
    roomTariffs.set(room, tariffs);
  }
  let landingFee = roomLandingFee.get(room);
  if (landingFee === undefined) {
    landingFee = DEFAULT_LANDING_FEE_EUR;
    roomLandingFee.set(room, landingFee);
  }
  return { tariffs, landingFee };
}

function sanitizeRole(val: unknown): PlayerRole {
  if (val === 'manager' || val === 'both') return val;
  return 'pilot';
}

function buildEconomySync(room: string) {
  const { tariffs, landingFee } = ensureRoomEconomy(room);
  const rp = getRoomPlayers(room);
  const { standings, winnerId } = computeStandings(
    rp.map((p) => ({
      id: p.id,
      callsign: p.callsign,
      role: p.role,
      money: p.money,
      color: p.color,
      activeTariffCount: tariffs.filter((t) => t.active && (!t.ownerId || t.ownerId === p.id)).length,
    }))
  );
  return {
    type: 'economy:sync',
    tariffs,
    landingFee,
    standings,
    winnerId,
    goalEuro: ECONOMY_GOAL_EUR,
  };
}

function broadcastEconomy(room: string): void {
  broadcastRoom(room, buildEconomySync(room));
}

const SABOTAGE_DURATIONS: Record<string, number> = {
  emp: 10,
  crosswind: 8,
  engine_cut: 6,
  chaff_smoke: 9,
  fire: 45,
  hydraulics: 25,
  pitot_icing: 25,
  electrical: 25,
  rudder_jam: 25,
  gear_jam: 25,
};
const SERVER_SABOTAGE_COOLDOWN_MS = 5500;
const ECONOMY_TICK_SEC = 4;

// Server-authoritative ad revenue tick (every 4s) for active managers/both players
setInterval(() => {
  const activeRooms = new Set<string>();
  for (const p of players.values()) activeRooms.add(p.room);

  for (const room of activeRooms) {
    const { tariffs } = ensureRoomEconomy(room);
    const rp = getRoomPlayers(room);
    const activeTraffic = 5 + rp.filter((p) => p.role !== 'manager').length;
    let changed = false;

    for (const p of rp) {
      if (p.role === 'manager' || p.role === 'both') {
        const applicable = tariffs.filter((t) => t.active && (!t.ownerId || t.ownerId === p.id));
        const earned = computeAdIncomePerTick(applicable, ECONOMY_TICK_SEC, activeTraffic);
        if (earned > 0) {
          p.money = Math.min(9999999, p.money + earned);
          changed = true;
        }
      }
    }
    if (changed) {
      broadcastEconomy(room);
    }
  }
}, ECONOMY_TICK_SEC * 1000);

// Heartbeat reaper so disconnected/headless tabs vanish promptly
setInterval(() => {
  for (const [ws, meta] of clients.entries()) {
    if (!meta.isAlive) {
      ws.terminate();
      clients.delete(ws);
      lastSabotageMs.delete(meta.id);
      lastLandingRewardMs.delete(meta.id);
      removePlayerClearances(meta.room, meta.id);
      if (players.delete(meta.id)) {
        broadcastRoom(meta.room, { type: 'player:left', id: meta.id });
        broadcastEconomy(meta.room);
      }
      continue;
    }
    meta.isAlive = false;
    try {
      ws.ping();
    } catch {
      // terminated next sweep
    }
  }
}, 10000);

function broadcastRoom(room: string, payload: unknown, exclude?: WebSocket): void {
  const json = JSON.stringify(payload);
  for (const [ws, meta] of clients.entries()) {
    if (meta.room === room && ws !== exclude && ws.readyState === WebSocket.OPEN) {
      ws.send(json);
    }
  }
}

function getRoomPlayers(room: string): PlayerRecord[] {
  const out: PlayerRecord[] = [];
  for (const p of players.values()) {
    if (p.room === room) out.push(p);
  }
  return out;
}

function removePlayerClearances(room: string, playerId: string): void {
  const list = roomClearances.get(room);
  if (!list || list.length === 0) return;
  const next = list.filter((r) => r.playerId !== playerId);
  if (next.length !== list.length) {
    roomClearances.set(room, next);
    broadcastRoom(room, { type: 'clearance:queue', requests: next });
  }
}

function sanitizeAircraft(val: unknown): AircraftId {
  if (val === 'extra330' || val === 'alpenjet' || val === 'beaver' || val === 'airliner' || val === 'helicopter') {
    return val;
  }
  return 'cessna172';
}

function clampNum(val: unknown, fallback: number, min: number, max: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

wss.on('connection', (ws, req) => {
  if (isProduction) {
    const allowedOrigins = String(process.env.ALLOWED_ORIGINS || '')
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean);
    if (allowedOrigins.length > 0) {
      const origin = String(req.headers.origin || '');
      if (!allowedOrigins.includes(origin)) {
        ws.close(1008, 'Origin nicht erlaubt');
        return;
      }
    }
  }

  ws.on('message', (raw) => {
    if (raw.toString().length > 16_384) {
      ws.close(1009, 'Nachricht zu groß');
    }
  });

  const id = `p${nextPlayerNum++}-${Date.now().toString(36)}`;
  const color = PILOT_COLORS[(nextPlayerNum - 2) % PILOT_COLORS.length];
  let currentRoom = 'ALPEN-1';

  clients.set(ws, { id, room: currentRoom, isAlive: true });
  ws.on('pong', () => {
    const meta = clients.get(ws);
    if (meta) meta.isAlive = true;
  });

  ws.on('message', (raw) => {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (msg.type === 'join') {
      const prevRoom = currentRoom;
      const newRoom =
        String(msg.room || 'ALPEN-1')
          .toUpperCase()
          .replace(/[^A-Z0-9_-]/g, '')
          .slice(0, 16) || 'ALPEN-1';
      const callsign =
        String(msg.callsign || `DL-${100 + nextPlayerNum}`)
          .trim()
          .slice(0, 18) || 'PILOT';
      const aircraft = sanitizeAircraft(msg.aircraft);
      const role = sanitizeRole(msg.role);
      const initialMoney = clampNum(msg.money, STARTING_MONEY_EUR, 0, 250000);

      if (prevRoom !== newRoom && players.has(id)) {
        removePlayerClearances(prevRoom, id);
        broadcastRoom(prevRoom, { type: 'player:left', id }, ws);
        broadcastEconomy(prevRoom);
      }

      currentRoom = newRoom;
      clients.set(ws, { id, room: currentRoom, isAlive: true });

      const prevSelf = players.get(id);
      const roomCount = getRoomPlayers(currentRoom).length;
      const lateralOffset = roomCount === 0 ? 0 : ((roomCount % 2 === 0 ? -1 : 1) * Math.ceil(roomCount / 2) * 18);

      const record: PlayerRecord = {
        id,
        callsign,
        aircraft,
        color,
        room: currentRoom,
        x: prevSelf ? prevSelf.x : -820 - (roomCount % 4) * 20,
        y: prevSelf ? prevSelf.y : 2,
        z: prevSelf ? prevSelf.z : lateralOffset,
        qx: prevSelf ? prevSelf.qx : 0,
        qy: prevSelf ? prevSelf.qy : -Math.SQRT1_2,
        qz: prevSelf ? prevSelf.qz : 0,
        qw: prevSelf ? prevSelf.qw : Math.SQRT1_2,
        headingDeg: prevSelf ? prevSelf.headingDeg : 90,
        altitudeM: prevSelf ? prevSelf.altitudeM : 0,
        iasKt: prevSelf ? prevSelf.iasKt : 0,
        throttle: prevSelf ? prevSelf.throttle : 0.1,
        gearDown: prevSelf ? prevSelf.gearDown : true,
        role,
        money: prevSelf ? prevSelf.money : initialMoney,
        updatedAt: Date.now(),
      };
      players.set(id, record);

      // Send full current room state & economy to joining client
      ws.send(JSON.stringify({ type: 'init', selfId: id, players: getRoomPlayers(currentRoom) }));
      ws.send(JSON.stringify(buildEconomySync(currentRoom)));
      // Notify others in room
      broadcastRoom(currentRoom, { type: 'player:joined', player: record }, ws);
      broadcastEconomy(currentRoom);
      return;
    }

    if (msg.type === 'state') {
      const existing = players.get(id);
      if (!existing) return;

      existing.callsign = String(msg.callsign || existing.callsign).trim().slice(0, 18) || existing.callsign;
      existing.aircraft = sanitizeAircraft(msg.aircraft ?? existing.aircraft);
      existing.x = clampNum(msg.x, existing.x, -15000, 15000);
      existing.y = clampNum(msg.y, existing.y, -50, 12000);
      existing.z = clampNum(msg.z, existing.z, -15000, 15000);
      existing.qx = clampNum(msg.qx, existing.qx, -1.1, 1.1);
      existing.qy = clampNum(msg.qy, existing.qy, -1.1, 1.1);
      existing.qz = clampNum(msg.qz, existing.qz, -1.1, 1.1);
      existing.qw = clampNum(msg.qw, existing.qw, -1.1, 1.1);
      existing.headingDeg = clampNum(msg.headingDeg, existing.headingDeg, 0, 360);
      existing.altitudeM = clampNum(msg.altitudeM, existing.altitudeM, 0, 12000);
      existing.iasKt = clampNum(msg.iasKt, existing.iasKt, 0, 900);
      existing.throttle = clampNum(msg.throttle, existing.throttle, 0, 1);
      existing.gearDown = Boolean(msg.gearDown);
      existing.updatedAt = Date.now();

      broadcastRoom(currentRoom, { type: 'player:state', player: existing }, ws);
      return;
    }

    if (msg.type === 'sabotage') {
      const sender = players.get(id);
      if (!sender) return;
      const action = String(msg.action || '');
      const durationSec = SABOTAGE_DURATIONS[action];
      if (!durationSec) return;

      const now = Date.now();
      const prevAt = lastSabotageMs.get(id) ?? 0;
      if (now - prevAt < SERVER_SABOTAGE_COOLDOWN_MS) {
        ws.send(JSON.stringify({
          type: 'sabotage:rejected',
          reason: 'System lädt noch auf.',
          retryAfterMs: SERVER_SABOTAGE_COOLDOWN_MS - (now - prevAt),
        }));
        return;
      }

      const targetId = String(msg.targetId || '').slice(0, 48);
      const isAi = Boolean(msg.isAi);
      const targetCallsign = String(msg.targetCallsign || targetId).trim().slice(0, 20) || 'ZIEL';
      if (!targetId) return;

      if (!isAi) {
        const target = players.get(targetId);
        if (!target || target.room !== currentRoom || target.id === id) return;
      }

      lastSabotageMs.set(id, now);
      const event = {
        type: 'sabotage:event',
        id: `sab-${nextMsgNum++}-${now.toString(36)}`,
        action,
        fromId: sender.id,
        fromCallsign: sender.callsign,
        targetId,
        targetCallsign: isAi ? targetCallsign : players.get(targetId)?.callsign || targetCallsign,
        isAi,
        durationSec,
        timestamp: now,
      };
      broadcastRoom(currentRoom, event);
      return;
    }

    if (msg.type === 'flare') {
      const sender = players.get(id);
      if (!sender) return;
      broadcastRoom(currentRoom, {
        type: 'flare:event',
        playerId: sender.id,
        callsign: sender.callsign,
        x: sender.x,
        y: sender.y,
        z: sender.z,
        timestamp: Date.now(),
      });
      return;
    }

    if (msg.type === 'role:set') {
      const p = players.get(id);
      if (!p) return;
      p.role = sanitizeRole(msg.role);
      p.updatedAt = Date.now();
      broadcastRoom(currentRoom, { type: 'player:state', player: p }, ws);
      broadcastEconomy(currentRoom);
      return;
    }

    if (msg.type === 'tariff:upsert') {
      const p = players.get(id);
      if (!p || p.role === 'pilot') return;
      const { tariffs } = ensureRoomEconomy(currentRoom);
      const raw = (msg.tariff ?? {}) as Partial<AdTariff>;
      const fallbackId = `t-${nextMsgNum++}-${Date.now().toString(36)}`;
      const clean = sanitizeTariffInput(
        { ...raw, ownerId: p.id, ownerCallsign: p.callsign },
        fallbackId
      );
      const idx = tariffs.findIndex((t) => t.id === clean.id);
      if (idx >= 0) {
        if (tariffs[idx].ownerId && tariffs[idx].ownerId !== p.id) return;
        tariffs[idx] = { ...tariffs[idx], ...clean, ownerId: tariffs[idx].ownerId || p.id, ownerCallsign: tariffs[idx].ownerCallsign || p.callsign };
      } else if (tariffs.length < 8) {
        tariffs.push(clean);
      }
      broadcastEconomy(currentRoom);
      return;
    }

    if (msg.type === 'tariff:delete') {
      const p = players.get(id);
      if (!p || p.role === 'pilot') return;
      const targetId = String(msg.tariffId || '');
      const { tariffs } = ensureRoomEconomy(currentRoom);
      const idx = tariffs.findIndex((t) => t.id === targetId);
      if (idx >= 0) {
        if (tariffs[idx].ownerId && tariffs[idx].ownerId !== p.id) return;
        tariffs.splice(idx, 1);
        broadcastEconomy(currentRoom);
      }
      return;
    }

    if (msg.type === 'landing_fee:set') {
      const p = players.get(id);
      if (!p || p.role === 'pilot') return;
      const fee = Math.round(clampNum(msg.landingFee, DEFAULT_LANDING_FEE_EUR, 0, 1500));
      roomLandingFee.set(currentRoom, fee);
      broadcastEconomy(currentRoom);
      return;
    }

    if (msg.type === 'economy:landing') {
      const p = players.get(id);
      if (!p) return;
      const now = Date.now();
      const prev = lastLandingRewardMs.get(id) ?? 0;
      if (now - prev < 6000) return;
      lastLandingRewardMs.set(id, now);

      const gradeRaw = String(msg.grade || 'Sanft');
      const grade: 'Perfekt' | 'Sanft' | 'Hart' | 'Bruchlandung' =
        gradeRaw === 'Perfekt' || gradeRaw === 'Hart' || gradeRaw === 'Bruchlandung' ? gradeRaw : 'Sanft';
      const onRunway = Boolean(msg.onRunway);
      const { tariffs, landingFee } = ensureRoomEconomy(currentRoom);

      const payout = computeLandingPayout({
        grade,
        onRunway,
        role: p.role,
        landingFee,
      });
      p.money = Math.max(0, Math.min(9999999, p.money + payout.net));

      // Credit other managers in the room with proportional landing fee + active ad landing fee bonuses
      if (grade !== 'Bruchlandung') {
        const managers = getRoomPlayers(currentRoom).filter(
          (mgr) => mgr.id !== p.id && (mgr.role === 'manager' || mgr.role === 'both')
        );
        if (managers.length > 0) {
          const sharedFee = landingFee / managers.length;
          for (const mgr of managers) {
            const applicable = tariffs.filter((t) => t.active && (!t.ownerId || t.ownerId === mgr.id));
            const feeEarned = computeManagerLandingFeeIncome(applicable, sharedFee);
            mgr.money = Math.min(9999999, mgr.money + feeEarned);
          }
        }
      }

      broadcastRoom(currentRoom, {
        type: 'economy:toast',
        text:
          grade === 'Bruchlandung'
            ? `${p.callsign}: Bruchlandung (-€ 1.200 Reparatur)`
            : `${p.callsign}: Landung (${grade}) · ${payout.net >= 0 ? '+' : ''}€ ${payout.net}`,
      });
      broadcastEconomy(currentRoom);
      return;
    }

    if (msg.type === 'economy:mission') {
      const p = players.get(id);
      if (!p) return;
      const reward = Math.round(clampNum(msg.reward, 0, 0, 10000));
      const label = String(msg.label || 'Mission').trim().slice(0, 64) || 'Mission';
      if (reward > 0) {
        p.money = Math.min(9999999, p.money + reward);
        broadcastRoom(currentRoom, {
          type: 'economy:toast',
          text: `${p.callsign}: ${label} (+€ ${reward})`,
        });
        broadcastEconomy(currentRoom);
      }
      return;
    }

    if (msg.type === 'economy:service') {
      const p = players.get(id);
      if (!p) return;
      const cost = Math.round(clampNum(msg.cost, 0, 0, 2000));
      const label = String(msg.label || 'Bodenservice').trim().slice(0, 64) || 'Bodenservice';
      if (cost > 0 && p.money >= cost) {
        p.money = Math.max(0, p.money - cost);
        broadcastRoom(currentRoom, {
          type: 'economy:toast',
          text: `${p.callsign}: ${label} (-€ ${cost})`,
        });
        broadcastEconomy(currentRoom);
      }
      return;
    }

    if (msg.type === 'clearance:request') {
      const p = players.get(id);
      if (!p || p.role === 'manager') return;
      const kind: ClearanceKind = msg.kind === 'landing' ? 'landing' : 'takeoff';
      const othersManaging = getRoomPlayers(currentRoom).filter(
        (other) => other.id !== id && (other.role === 'manager' || other.role === 'both')
      );

      if (othersManaging.length === 0) {
        ws.send(JSON.stringify({ type: 'clearance:status', kind, status: 'pending', by: 'Tower LOWI' }));
        setTimeout(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'clearance:status', kind, status: 'granted', by: 'Tower LOWI' }));
          }
        }, 900);
        return;
      }

      const list = roomClearances.get(currentRoom) ?? [];
      const req: ClearanceRequest = {
        id: `clr-${nextMsgNum++}-${Date.now().toString(36)}`,
        playerId: id,
        callsign: p.callsign,
        kind,
        requestedAt: Date.now(),
      };
      const filtered = list.filter((r) => !(r.playerId === id && r.kind === kind));
      filtered.push(req);
      roomClearances.set(currentRoom, filtered.slice(-10));
      ws.send(JSON.stringify({ type: 'clearance:status', kind, status: 'pending', by: 'Verwalter' }));
      broadcastRoom(currentRoom, { type: 'clearance:queue', requests: filtered.slice(-10) });
      broadcastRoom(currentRoom, {
        type: 'economy:toast',
        text: `${p.callsign} erbittet ${kind === 'takeoff' ? 'Startfreigabe' : 'Landefreigabe'}`,
      });
      return;
    }

    if (msg.type === 'clearance:decide') {
      const mgr = players.get(id);
      if (!mgr || mgr.role === 'pilot') return;
      const targetId = String(msg.playerId || '');
      const kind: ClearanceKind = msg.kind === 'landing' ? 'landing' : 'takeoff';
      const approved = Boolean(msg.approved);
      const list = roomClearances.get(currentRoom) ?? [];
      const nextList = list.filter((r) => !(r.playerId === targetId && r.kind === kind));
      roomClearances.set(currentRoom, nextList);
      broadcastRoom(currentRoom, { type: 'clearance:queue', requests: nextList });

      for (const [clientWs, meta] of clients.entries()) {
        if (meta.id === targetId && clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(
            JSON.stringify({
              type: 'clearance:status',
              kind,
              status: approved ? 'granted' : 'denied',
              by: mgr.callsign,
            })
          );
        }
      }
      return;
    }

    if (msg.type === 'economy:fine') {
      const p = players.get(id);
      if (!p) return;
      const amount = Math.round(clampNum(msg.amount, 800, 50, 5000));
      const reason = String(msg.reason || 'Verstoß').trim().slice(0, 64);
      p.money = Math.max(0, p.money - amount);
      const commission = computeManagerFineCommission(amount);
      if (commission > 0) {
        const managers = getRoomPlayers(currentRoom).filter(
          (m) => m.id !== p.id && (m.role === 'manager' || m.role === 'both')
        );
        if (managers.length > 0) {
          const share = Math.max(1, Math.round(commission / managers.length));
          for (const mgr of managers) {
            mgr.money = Math.min(9999999, mgr.money + share);
          }
        }
      }
      broadcastRoom(currentRoom, {
        type: 'economy:toast',
        text: `${p.callsign}: ${reason} (-€ ${amount})`,
      });
      broadcastEconomy(currentRoom);
      return;
    }

    if (msg.type === 'collide:hit') {
      const sender = players.get(id);
      if (!sender) return;
      const targetId = String(msg.targetId || '');
      const shielded = Boolean(msg.shielded);
      const target = players.get(targetId);
      if (!target || target.room !== currentRoom || target.id === id) return;

      if (shielded) {
        target.money = Math.max(0, target.money - 900);
        broadcastRoom(currentRoom, {
          type: 'sabotage:event',
          id: `col-${nextMsgNum++}-${Date.now().toString(36)}`,
          action: 'crosswind',
          fromId: sender.id,
          fromCallsign: `${sender.callsign} (Schutz)`,
          targetId: target.id,
          targetCallsign: target.callsign,
          isAi: false,
          durationSec: 7,
          timestamp: Date.now(),
        });
        broadcastRoom(currentRoom, {
          type: 'economy:toast',
          text: `${sender.callsign} Kollisions-Schutz trifft ${target.callsign} (-€ 900)!`,
        });
        broadcastEconomy(currentRoom);
      }
      return;
    }

    if (msg.type === 'chat') {
      const p = players.get(id);
      if (!p) return;
      const text = String(msg.text || '').trim().slice(0, 240);
      if (!text) return;
      const message = {
        id: `m${nextMsgNum++}-${Date.now().toString(36)}`,
        callsign: p.callsign,
        text,
        color: p.color,
        timestamp: Date.now(),
      };
      broadcastRoom(currentRoom, { type: 'chat', message });
    }
  });

  ws.on('close', () => {
    clients.delete(ws);
    lastSabotageMs.delete(id);
    lastLandingRewardMs.delete(id);
    removePlayerClearances(currentRoom, id);
    if (players.delete(id)) {
      broadcastRoom(currentRoom, { type: 'player:left', id });
      broadcastEconomy(currentRoom);
    }
  });
});

// Serve the single self-contained HTML file for every non-API route
async function startServer() {
  const singleFileCandidates = [
    path.join(__dirname, 'alpenflug.html'),
    path.join(process.cwd(), 'standalone', 'alpenflug.html'),
    path.join(process.cwd(), 'alpenflug.html'),
  ];
  const singleFile = singleFileCandidates.find((p) => fs.existsSync(p));

  if (singleFile) {
    const staticDir = path.dirname(singleFile);
    // Immutable cache for sidecar assets, but never cache the app shell
    app.get(/\.(png|ico|svg|webmanifest)$/, (req, res, next) => {
      const file = path.join(staticDir, path.basename(req.path));
      if (fs.existsSync(file)) {
        res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
        return res.sendFile(file);
      }
      return next();
    });
    app.get('/', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(singleFile);
    });
    app.get('/alpenflug.html', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(singleFile);
    });
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(singleFile);
    });
  } else {
    console.warn('Warnung: standalone/alpenflug.html nicht gefunden.');
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`ALPENFLUG Server aktiv auf http://localhost:${PORT}`);
    console.log(`  Single-File-App: ${singleFile ?? 'FEHLT'}`);
    console.log(`  WebSocket:       ws://localhost:${PORT}/ws`);
    console.log(`  API:             /api/health, /api/chat, /api/weather`);
  });
}

startServer().catch((err) => {
  console.error('Server-Start fehlgeschlagen:', err);
  process.exit(1);
});
