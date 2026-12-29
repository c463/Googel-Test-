import React, { useEffect, useRef, useState } from 'react';
import { X, Radio, Send, Loader2 } from 'lucide-react';
import type { AtcMessage, AtcPersona } from '../game/types';
import { AIRPORTS } from '../game/airports';
import type { HudSnapshot } from '../game/scene3d';
import { worldToLatLng } from '../game/geo';

interface AtcChatDrawerProps {
  open: boolean;
  onClose: () => void;
  hud: HudSnapshot;
  aircraftName: string;
  windSpeedMs: number;
  windDirDeg: number;
  callsign: string;
}

const PERSONA_META: Record<AtcPersona, { label: string; subtitle: string; quickPrompts: string[] }> = {
  tower: {
    label: 'Tower',
    subtitle: 'LOWI · 120.100 MHz',
    quickPrompts: [
      'Erbitte Startfreigabe Piste 08.',
      'Aktuelle Position melden, erbitte Anflugvektor.',
      'Erbitte Landefreigabe Piste 26.',
    ],
  },
  instructor: {
    label: 'Fluglehrer',
    subtitle: 'Co-Pilot & Aerodynamik',
    quickPrompts: [
      'Wie starte ich sicher ab Innsbruck?',
      'Analysiere meine aktuellen Flugdaten.',
      'Wie fange ich einen Strömungsabriss ab?',
    ],
  },
  atis: {
    label: 'ATIS',
    subtitle: 'Wetter & Kurz-Checkliste',
    quickPrompts: [
      'Start-Checkliste für mein Flugzeug.',
      'Lande-Checkliste LOWI.',
      'Kurzes Wind- & Anflugbriefing.',
    ],
  },
};

export const AtcChatDrawer: React.FC<AtcChatDrawerProps> = ({
  open,
  onClose,
  hud,
  aircraftName,
  windSpeedMs,
  windDirDeg,
  callsign,
}) => {
  const [persona, setPersona] = useState<AtcPersona>('tower');
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [messages, setMessages] = useState<AtcMessage[]>([
    {
      id: 'welcome-tower',
      role: 'assistant',
      persona: 'tower',
      model: 'gemini-helium',
      timestamp: Date.now(),
      text: `Innsbruck Tower hier, guten Tag ${callsign || 'Pilot'}. Piste 08/26 ist frei. Melden Sie Start- oder Anflugwunsch.`,
    },
  ]);

  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, open, loading]);

  const sendMessage = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || loading) return;

    const userMsg: AtcMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text,
      persona,
      model: PERSONA_META[persona].label,
      timestamp: Date.now(),
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setError(null);
    setLoading(true);

    const geo = worldToLatLng(hud.x, hud.z);

    // Find closest live AI air traffic aircraft for realistic Tower advisories
    let nearestAi = '';
    if (hud.aiTraffic.length > 0) {
      let bestDist = Infinity;
      let best = hud.aiTraffic[0];
      for (const ai of hud.aiTraffic) {
        const d = Math.hypot(ai.x - hud.x, ai.z - hud.z);
        if (d < bestDist) {
          bestDist = d;
          best = ai;
        }
      }
      nearestAi = `${best.callsign} (${best.phase}, ${(bestDist / 1852).toFixed(1)} NM, ${Math.round(best.altitudeM * 3.28084)} ft)`;
    }

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          persona,
          message: text,
          history: messages.slice(-10).map((m) => ({ role: m.role, text: m.text })),
          telemetry: {
            aircraft: aircraftName,
            airportId: (hud.onGround ? hud.nearestAirport.id : hud.ils.airportId),
            altitudeFt: hud.altitudeFt,
            aglM: hud.aglM,
            iasKt: hud.iasKt,
            headingDeg: hud.headingDeg,
            verticalSpeedFpm: hud.verticalSpeedFpm,
            throttle: hud.throttle,
            flaps: hud.flaps,
            gearDown: hud.gearDown,
            onGround: hud.onGround,
            stallWarning: hud.stallWarning,
            activeRunway: hud.ils.activeRunway,
            distNm: hud.ils.distToThresholdNm,
            glideslopeDeg: hud.ils.glideslopeDeg,
            autopilot: hud.autopilot,
            nearestTraffic: nearestAi,
            lat: geo.lat,
            lng: geo.lng,
            windSpeedMs,
            windDirDeg,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || `Funkfehler (${res.status})`);
        return;
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: String(data.reply || ''),
          persona,
          model: String(data.model || 'gemini-helium'),
          timestamp: Date.now(),
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verbindungsfehler zur Flugsicherung.');
    } finally {
      setLoading(false);
    }
  };

  if (!open) return null;

  const activeAp = AIRPORTS[hud.onGround ? hud.nearestAirport.id : hud.ils.airportId] ?? AIRPORTS.LOWI;
  const meta =
    persona === 'tower'
      ? {
          label: 'Tower',
          subtitle: `${activeAp.id} (${activeAp.city}) · ${activeAp.towerFreq}`,
          quickPrompts: [
            `Erbitte Startfreigabe ${activeAp.id} Piste ${activeAp.runwayPrimary}.`,
            `Aktuelle Position melden, erbitte Anflugvektor ${hud.ils.airportId}.`,
            `Erbitte Landefreigabe ${hud.ils.airportId} Piste ${hud.ils.activeRunway}.`,
          ],
        }
      : PERSONA_META[persona];

  return (
    <aside
      aria-label="Flugsicherung Funkchat"
      className="pointer-events-auto fixed right-4 top-16 bottom-20 w-[340px] max-w-[calc(100vw-2rem)] z-40 flex flex-col rounded-lg border border-slate-700/90 bg-slate-950/95 shadow-2xl overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 bg-slate-900">
        <div className="flex items-center gap-2 min-w-0">
          <Radio className="w-4 h-4 text-amber-400 shrink-0" />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-100 truncate leading-tight">
              Flugsicherung & Co-Pilot
            </h2>
            <p className="text-[11px] text-slate-400 hud-num truncate">
              {meta.subtitle}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Funkchat schließen"
          className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Role segmented selector */}
      <div className="grid grid-cols-3 gap-1 p-2 border-b border-slate-800 bg-slate-900/70">
        {(['tower', 'instructor', 'atis'] as AtcPersona[]).map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => setPersona(p)}
            className={`py-1.5 px-2 rounded text-xs font-medium transition-colors whitespace-nowrap ${
              persona === p
                ? 'bg-amber-500 text-slate-950'
                : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            {PERSONA_META[p].label}
          </button>
        ))}
      </div>

      {/* Messages thread */}
      <div ref={scrollRef} className="flight-scroll flex-1 overflow-y-auto p-3 space-y-2.5 text-xs">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}
          >
            <span className="text-[10px] text-slate-400 mb-0.5 px-1">
              {m.role === 'user' ? callsign || 'Pilot' : PERSONA_META[m.persona].label}
            </span>
            <div
              className={`max-w-[88%] px-3 py-2 rounded-md leading-relaxed whitespace-pre-wrap ${
                m.role === 'user'
                  ? 'bg-sky-600/90 text-white'
                  : 'bg-slate-800 text-slate-100 border border-slate-700'
              }`}
            >
              {m.text}
            </div>
          </div>
        ))}
        {loading && (
          <div className="flex items-center gap-2 text-slate-400 px-2 py-1 text-xs">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
            <span>Funkspruch wird übertragen…</span>
          </div>
        )}
        {error && (
          <div className="px-3 py-2 rounded bg-red-950/80 border border-red-700/70 text-red-200 text-xs">
            {error}
          </div>
        )}
      </div>

      {/* Quick prompts */}
      <div className="px-3 pt-2 pb-1 flex flex-wrap gap-1 border-t border-slate-800 bg-slate-900/50">
        {meta.quickPrompts.map((qp) => (
          <button
            key={qp}
            type="button"
            onClick={() => void sendMessage(qp)}
            disabled={loading}
            className="text-[10px] px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition-colors disabled:opacity-50 truncate max-w-full"
          >
            {qp}
          </button>
        ))}
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage(input);
        }}
        className="flex items-center gap-2 p-2.5 border-t border-slate-800 bg-slate-900"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Funkspruch eingeben…"
          aria-label="Funkspruch an die Flugsicherung"
          className="flex-1 min-w-0 bg-slate-950 border border-slate-700 rounded px-2.5 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-amber-400"
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          aria-label="Senden"
          className="p-2 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 disabled:opacity-40 transition-colors shrink-0"
        >
          <Send className="w-3.5 h-3.5" />
        </button>
      </form>
    </aside>
  );
};
