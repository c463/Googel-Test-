import React, { useEffect, useMemo, useState } from 'react';
import { APIProvider, AdvancedMarker, Map as GoogleMap, Pin, useMap } from '@vis.gl/react-google-maps';
import { X, Navigation, CloudRain, Crosshair } from 'lucide-react';
import type { HudSnapshot } from '../game/scene3d';
import { AIRPORT_LIST } from '../game/airports';
import type { AirportId, AiTrafficAircraft, RemotePlayer, WeatherState } from '../game/types';
import { formatCoord, ORIGIN_LAT, ORIGIN_LNG, worldToLatLng } from '../game/geo';

interface LiveMapModalProps {
  open: boolean;
  onClose: () => void;
  hud: HudSnapshot;
  remotePlayers: RemotePlayer[];
  aiTraffic: AiTrafficAircraft[];
  weather: WeatherState;
  onRefreshLiveWeather: () => void;
  weatherLoading: boolean;
  weatherError: string | null;
  quotaExceeded: boolean;
  onSelectNavAirport?: (id: AirportId | null) => void;
}

const MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

const MapFollower: React.FC<{
  target: { lat: number; lng: number };
  follow: boolean;
  recenterTick: number;
}> = ({ target, follow, recenterTick }) => {
  const map = useMap();
  useEffect(() => {
    if (!map) return;
    if (follow || recenterTick > 0) {
      map.panTo(target);
    }
  }, [map, target, follow, recenterTick]);
  return null;
};

export const LiveMapModal: React.FC<LiveMapModalProps> = ({
  open,
  onClose,
  hud,
  remotePlayers,
  aiTraffic,
  weather,
  onRefreshLiveWeather,
  weatherLoading,
  weatherError,
  quotaExceeded,
  onSelectNavAirport,
}) => {
  const [mapType, setMapType] = useState<'hybrid' | 'terrain' | 'roadmap'>('hybrid');
  const [followPlane, setFollowPlane] = useState(false);
  const [recenterTick, setRecenterTick] = useState(0);

  const selfPos = useMemo(() => worldToLatLng(hud.x, hud.z), [hud.x, hud.z]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-label="Live-Flugkarte Google Maps"
      className="pointer-events-auto fixed inset-4 md:inset-10 z-50 flex flex-col rounded-lg border border-slate-700 bg-slate-950 shadow-2xl overflow-hidden"
    >
      {/* Top toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-800 bg-slate-900">
        <div className="flex items-center gap-3 min-w-0">
          <Navigation className="w-4 h-4 text-sky-400 shrink-0" />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-100 truncate">
              Live-Flugkarte · Alpenraum (4 Flughäfen · Ziel: {hud.ils.airportId})
            </h2>
            <p className="text-[11px] text-slate-400 hud-num truncate">
              {formatCoord(selfPos.lat, 'N', 'S')} · {formatCoord(selfPos.lng, 'E', 'W')} · HDG{' '}
              {Math.round(hud.headingDeg).toString().padStart(3, '0')}° · {Math.round(hud.altitudeFt)} ft MSL
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center rounded bg-slate-950 border border-slate-700 p-0.5 text-[11px]">
            {([
              ['hybrid', 'Satellit'],
              ['terrain', 'Gelände'],
              ['roadmap', 'Karte'],
            ] as const).map(([type, label]) => (
              <button
                key={type}
                type="button"
                onClick={() => setMapType(type)}
                className={`px-2.5 py-1 rounded transition-colors whitespace-nowrap ${
                  mapType === type ? 'bg-sky-600 text-white' : 'text-slate-300 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              setFollowPlane((prev) => !prev);
              setRecenterTick((n) => n + 1);
            }}
            title="Flugzeug zentrieren / verfolgen"
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded border text-xs transition-colors whitespace-nowrap ${
              followPlane
                ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-100'
            }`}
          >
            <Crosshair className="w-3.5 h-3.5" />
            <span>{followPlane ? 'Folgt' : 'Zentrieren'}</span>
          </button>

          <button
            type="button"
            onClick={onRefreshLiveWeather}
            disabled={weatherLoading}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-100 transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            <CloudRain className="w-3.5 h-3.5 text-sky-400" />
            <span>{weatherLoading ? 'Lädt…' : 'Live-Wetter'}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Karte schließen"
            className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Weather & Airport Nav inline bar */}
      <div className="px-4 py-1.5 border-b border-slate-800 bg-slate-900/70 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300">
        <div className="flex flex-wrap items-center gap-3 hud-num">
          <span>Wetter: {weather.conditionLabel}</span>
          <span aria-hidden="true">·</span>
          <span>
            Wind {Math.round(weather.windSpeedMs * 1.94384)} kt aus {Math.round(weather.windDirDeg)}°
          </span>
          <span aria-hidden="true">·</span>
          <span>Piloten: {remotePlayers.length + 1}</span>
          <span aria-hidden="true">·</span>
          <span>KI-Verkehr: {aiTraffic.length}</span>
        </div>
        {onSelectNavAirport && (
          <div className="flex flex-wrap items-center gap-1 hud-num">
            <span className="text-slate-400 mr-1">Nav/ILS-Ziel:</span>
            <button
              type="button"
              onClick={() => onSelectNavAirport(null)}
              className={`px-2 py-0.5 rounded border text-[10px] font-semibold transition-colors ${
                hud.navAirportId === null
                  ? 'bg-sky-600 border-sky-400 text-white'
                  : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
              }`}
            >
              AUTO
            </button>
            {AIRPORT_LIST.map((ap) => (
              <button
                key={ap.id}
                type="button"
                onClick={() => onSelectNavAirport(ap.id)}
                className={`px-2 py-0.5 rounded border text-[10px] font-semibold transition-colors ${
                  hud.navAirportId === ap.id
                    ? 'bg-amber-400 border-amber-300 text-slate-950'
                    : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                }`}
              >
                {ap.id} · {ap.city} ({ap.runwayLabel})
              </button>
            ))}
          </div>
        )}
        {weatherError && <span className="text-amber-300">{weatherError}</span>}
      </div>

      {/* Map Viewport (explicit non-zero flex-1 height) */}
      <div className="relative flex-1 min-h-[300px] w-full bg-slate-900">
        {!MAPS_API_KEY || quotaExceeded ? (
          <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center space-y-3 bg-slate-950">
            <p className="text-sm text-amber-300 font-medium">
              {quotaExceeded
                ? 'Google Maps Platform Kontingent erreicht.'
                : 'Google Maps API-Schlüssel wird geladen oder ist noch nicht aktiv.'}
            </p>
            <p className="text-xs text-slate-400 max-w-lg hud-num">
              Aktuelle GPS-Position: {formatCoord(selfPos.lat, 'N', 'S')}, {formatCoord(selfPos.lng, 'E', 'W')} ·
              Flughäfen: LOWI Innsbruck ({ORIGIN_LAT.toFixed(3)}°N, {ORIGIN_LNG.toFixed(3)}°E), LOIK Kufstein, LOIJ St. Johann, LOIR Reutte
            </p>
          </div>
        ) : (
          <APIProvider apiKey={MAPS_API_KEY} libraries={['marker']} language="de" region="DE">
            <GoogleMap
              style={{ width: '100%', height: '100%' }}
              mapId="DEMO_MAP_ID"
              mapTypeId={mapType}
              defaultCenter={selfPos}
              defaultZoom={11}
              gestureHandling="greedy"
              disableDefaultUI={false}
              onDragstart={() => setFollowPlane(false)}
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            >
              <MapFollower target={selfPos} follow={followPlane} recenterTick={recenterTick} />
              {/* All 4 Alpine Airport markers */}
              {AIRPORT_LIST.map((ap) => {
                const pos = worldToLatLng(ap.x, ap.z);
                const isTarget = hud.ils.airportId === ap.id;
                return (
                  <AdvancedMarker
                    key={ap.id}
                    position={pos}
                    title={`${ap.name} (${ap.icao} · Piste ${ap.runwayLabel} · ${ap.elevationMsl} m)`}
                    onClick={() => onSelectNavAirport?.(ap.id)}
                  >
                    <div className="flex flex-col items-center">
                      <span
                        className={`px-1.5 py-0.5 mb-0.5 rounded text-[10px] font-mono border whitespace-nowrap ${
                          isTarget
                            ? 'bg-amber-400 text-slate-950 border-amber-200 font-bold'
                            : 'bg-slate-950/90 text-slate-100 border-slate-600'
                        }`}
                      >
                        {ap.id} · {ap.city}
                      </span>
                      <Pin
                        background={ap.accentColor}
                        borderColor="#0f172a"
                        glyphColor="#0f172a"
                        scale={isTarget ? 1.05 : 0.85}
                      />
                    </div>
                  </AdvancedMarker>
                );
              })}

              {/* Player live position marker rotated by heading */}
              <AdvancedMarker position={selfPos} title="Eigenes Flugzeug">
                <div
                  style={{
                    transform: `rotate(${hud.headingDeg}deg)`,
                  }}
                  className="w-7 h-7 flex items-center justify-center drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]"
                >
                  <svg viewBox="0 0 24 24" className="w-6 h-6 text-amber-400" fill="currentColor">
                    <path d="M12 2L14.5 9.5L22 14V16L14.5 13.5V19L17 21V22.5L12 21L7 22.5V21L9.5 19V13.5L2 16V14L9.5 9.5L12 2Z" />
                  </svg>
                </div>
              </AdvancedMarker>

              {/* Live Multiplayer aircraft markers */}
              {remotePlayers.map((rp) => {
                const pos = worldToLatLng(rp.x, rp.z);
                return (
                  <AdvancedMarker
                    key={rp.id}
                    position={pos}
                    title={`${rp.callsign} (${Math.round(rp.iasKt)} kt)`}
                  >
                    <div className="flex flex-col items-center">
                      <span className="px-1.5 py-0.5 mb-0.5 rounded text-[10px] font-mono bg-slate-950/90 text-white border border-slate-600 whitespace-nowrap">
                        {rp.callsign}
                      </span>
                      <div
                        style={{ transform: `rotate(${rp.headingDeg}deg)`, color: rp.color }}
                        className="w-5 h-5"
                      >
                        <svg viewBox="0 0 24 24" className="w-5 h-5" fill="currentColor">
                          <path d="M12 2L14.5 9.5L22 14V16L14.5 13.5V19L17 21V22.5L12 21L7 22.5V21L9.5 19V13.5L2 16V14L9.5 9.5L12 2Z" />
                        </svg>
                      </div>
                    </div>
                  </AdvancedMarker>
                );
              })}
              {/* Live AI traffic aircraft markers */}
              {aiTraffic.map((ai) => {
                const pos = worldToLatLng(ai.x, ai.z);
                return (
                  <AdvancedMarker
                    key={ai.id}
                    position={pos}
                    title={`KI · ${ai.callsign} (${ai.phase}, ${Math.round(ai.iasKt)} kt)`}
                  >
                    <div className="flex flex-col items-center opacity-90">
                      <span className="px-1.5 py-0.5 mb-0.5 rounded text-[9px] font-mono bg-slate-900/90 text-sky-200 border border-sky-500/40 whitespace-nowrap">
                        {ai.callsign}
                      </span>
                      <div
                        style={{ transform: `rotate(${ai.headingDeg}deg)`, color: ai.color }}
                        className="w-4 h-4"
                      >
                        <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor">
                          <path d="M12 2L14.5 9.5L22 14V16L14.5 13.5V19L17 21V22.5L12 21L7 22.5V21L9.5 19V13.5L2 16V14L9.5 9.5L12 2Z" />
                        </svg>
                      </div>
                    </div>
                  </AdvancedMarker>
                );
              })}

              {/* POLIZEI-1 Interceptor Marker */}
              {(() => {
                const polPos = worldToLatLng(hud.policeUnit.x, hud.policeUnit.z);
                return (
                  <AdvancedMarker
                    position={polPos}
                    title={`${hud.policeUnit.callsign} (${hud.policeUnit.mode})`}
                  >
                    <div className="flex flex-col items-center">
                      <span className="px-1.5 py-0.5 mb-0.5 rounded text-[9px] font-mono bg-blue-950/95 text-sky-200 border border-red-500/80 whitespace-nowrap">
                        {hud.policeUnit.callsign}
                      </span>
                      <div
                        style={{ transform: `rotate(${hud.policeUnit.headingDeg}deg)` }}
                        className="w-5 h-5 text-sky-400"
                      >
                        <svg viewBox="0 0 24 24" className="w-5 h-5" fill="currentColor">
                          <path d="M12 2L14.5 9.5L22 14V16L14.5 13.5V19L17 21V22.5L12 21L7 22.5V21L9.5 19V13.5L2 16V14L9.5 9.5L12 2Z" />
                        </svg>
                      </div>
                    </div>
                  </AdvancedMarker>
                );
              })()}

              {/* Emergency Notwasserung / Firefighting scoop lakes & active Wildfire site */}
              {(hud.onFire || hud.activeMission?.type === 'firefighting') &&
                [
                  { name: 'Inn-See Ost (Wasseraufnahme)', x: 2650, z: 520 },
                  { name: 'Baggersee West (Wasseraufnahme)', x: -3100, z: -1280 },
                ].map((lake) => (
                  <AdvancedMarker
                    key={lake.name}
                    position={worldToLatLng(lake.x, lake.z)}
                    title={lake.name}
                  >
                    <div className="px-2 py-0.5 rounded bg-cyan-950/95 border border-cyan-300 text-cyan-200 text-[10px] font-bold whitespace-nowrap shadow">
                      {lake.name}
                    </div>
                  </AdvancedMarker>
                ))}

              {hud.wildfirePos && (
                <AdvancedMarker
                  position={worldToLatLng(hud.wildfirePos.x, hud.wildfirePos.z)}
                  title={hud.wildfirePos.name}
                >
                  <div className="px-2 py-0.5 rounded bg-orange-950/95 border border-orange-400 text-orange-200 text-[10px] font-bold whitespace-nowrap shadow animate-pulse">
                    🔥 {hud.wildfirePos.name}
                  </div>
                </AdvancedMarker>
              )}
            </GoogleMap>
          </APIProvider>
        )}
      </div>
    </div>
  );
};
