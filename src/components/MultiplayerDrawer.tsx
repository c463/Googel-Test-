import React, { useEffect, useState } from 'react';
import { X, Users, Copy, Check, Send, Crosshair } from 'lucide-react';
import type { MultiplayerChatMsg, RemotePlayer } from '../game/types';

interface MultiplayerDrawerProps {
  open: boolean;
  onClose: () => void;
  status: 'connecting' | 'connected' | 'disconnected';
  room: string;
  callsign: string;
  remotePlayers: RemotePlayer[];
  chatMessages: MultiplayerChatMsg[];
  onSwitchRoom: (room: string, callsign: string) => void;
  onSendChat: (text: string) => void;
  onQuickSabotage?: (targetId: string, callsign: string) => void;
}

export const MultiplayerDrawer: React.FC<MultiplayerDrawerProps> = ({
  open,
  onClose,
  status,
  room,
  callsign,
  remotePlayers,
  chatMessages,
  onSwitchRoom,
  onSendChat,
  onQuickSabotage,
}) => {
  const [roomInput, setRoomInput] = useState(room);
  const [callsignInput, setCallsignInput] = useState(callsign);
  const [chatText, setChatText] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setRoomInput(room);
  }, [room]);

  useEffect(() => {
    setCallsignInput(callsign);
  }, [callsign]);

  if (!open) return null;

  const statusLabel =
    status === 'connected'
      ? 'Verbunden'
      : status === 'connecting'
      ? 'Verbindet…'
      : 'Getrennt';

  const handleCopy = () => {
    void navigator.clipboard?.writeText(room);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <aside
      aria-label="Multiplayer Lobby"
      className="pointer-events-auto fixed left-4 top-16 bottom-20 w-[320px] max-w-[calc(100vw-2rem)] z-40 flex flex-col rounded-lg border border-slate-700/90 bg-slate-950/95 shadow-2xl overflow-hidden"
    >
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800 bg-slate-900">
        <div className="flex items-center gap-2 min-w-0">
          <Users className="w-4 h-4 text-sky-400 shrink-0" />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-100 truncate">Multiplayer-Luftraum</h2>
            <p className="text-[11px] text-slate-400 hud-num">
              {statusLabel} · {remotePlayers.length + 1} im Raum
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Multiplayer schließen"
          className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Room & callsign form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSwitchRoom(roomInput, callsignInput);
        }}
        className="p-3 border-b border-slate-800 space-y-2 bg-slate-900/50"
      >
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="mp-room" className="block text-[10px] text-slate-400 mb-1">
              Raum-Code
            </label>
            <div className="flex items-center gap-1">
              <input
                id="mp-room"
                type="text"
                value={roomInput}
                onChange={(e) => setRoomInput(e.target.value.toUpperCase().slice(0, 16))}
                className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1.5 text-xs hud-num text-white focus:outline-none focus:border-sky-400"
              />
              <button
                type="button"
                onClick={handleCopy}
                aria-label="Raum-Code kopieren"
                className="p-1.5 rounded border border-slate-700 bg-slate-800 text-slate-300 hover:text-white"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
          <div>
            <label htmlFor="mp-callsign" className="block text-[10px] text-slate-400 mb-1">
              Rufzeichen
            </label>
            <input
              id="mp-callsign"
              type="text"
              value={callsignInput}
              onChange={(e) => setCallsignInput(e.target.value.slice(0, 18))}
              className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1.5 text-xs hud-num text-white focus:outline-none focus:border-sky-400"
            />
          </div>
        </div>
        <button
          type="submit"
          className="w-full py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium transition-colors"
        >
          Raum beitreten / übernehmen
        </button>
      </form>

      {/* Active pilots list */}
      <div className="px-3 py-2.5 border-b border-slate-800 space-y-1.5 max-h-40 overflow-y-auto flight-scroll">
        <div className="text-[11px] font-medium text-slate-400">Piloten in {room}</div>
        <div className="flex items-center justify-between text-xs py-1">
          <span className="text-amber-300 font-medium hud-num">{callsign} (Du)</span>
          <span className="text-[11px] text-slate-400">Aktiv</span>
        </div>
        {remotePlayers.length === 0 ? (
          <p className="text-[11px] text-slate-500">
            Teile den Raum-Code {room}, um mit anderen Piloten in Echtzeit zu fliegen.
          </p>
        ) : (
          remotePlayers.map((rp) => (
            <div key={rp.id} className="flex items-center justify-between gap-2 text-xs py-1 border-t border-slate-800/70">
              <div className="min-w-0">
                <div className="font-medium hud-num truncate" style={{ color: rp.color }}>
                  {rp.callsign}
                </div>
                <div className="text-[10px] text-slate-400 hud-num">
                  {rp.role === 'manager'
                    ? 'Verwalter (Tower)'
                    : `${Math.round(rp.iasKt)} kt · ${Math.round(rp.altitudeM)} m`}
                </div>
              </div>
              {onQuickSabotage && rp.role !== 'manager' && (
                <button
                  type="button"
                  onClick={() => onQuickSabotage(rp.id, rp.callsign)}
                  className="flex items-center gap-1 px-2 py-1 rounded border border-rose-500/50 bg-rose-950/70 hover:bg-rose-900 text-[10px] font-semibold text-rose-200 shrink-0"
                  title={`${rp.callsign} sabotieren`}
                >
                  <Crosshair className="w-3 h-3" />
                  <span>Stören</span>
                </button>
              )}
            </div>
          ))
        )}
      </div>

      {/* Room pilot chat */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2 text-xs flight-scroll">
        {chatMessages.length === 0 ? (
          <p className="text-[11px] text-slate-500">Noch keine Nachrichten im Raum-Funk.</p>
        ) : (
          chatMessages.map((m) => (
            <div key={m.id} className="leading-snug">
              <span className="font-semibold hud-num mr-1.5" style={{ color: m.color }}>
                {m.callsign}:
              </span>
              <span className="text-slate-200">{m.text}</span>
            </div>
          ))
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (chatText.trim()) {
            onSendChat(chatText);
            setChatText('');
          }
        }}
        className="flex items-center gap-2 p-2.5 border-t border-slate-800 bg-slate-900"
      >
        <input
          type="text"
          value={chatText}
          onChange={(e) => setChatText(e.target.value)}
          placeholder="An Piloten funken…"
          aria-label="Nachricht an andere Piloten"
          className="flex-1 min-w-0 bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-sky-400"
        />
        <button
          type="submit"
          aria-label="Funknachricht senden"
          className="p-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white shrink-0"
        >
          <Send className="w-3.5 h-3.5" />
        </button>
      </form>
    </aside>
  );
};
