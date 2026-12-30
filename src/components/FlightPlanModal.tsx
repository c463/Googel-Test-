import React, { useState } from 'react';
import { Route, X, Plus, Trash2, Navigation, Compass } from 'lucide-react';
import { loadFlightPlan, saveFlightPlan, DEFAULT_WAYPOINTS, type Waypoint } from '../game/flightPlan';

interface FlightPlanModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentX: number;
  currentZ: number;
}

export const FlightPlanModal: React.FC<FlightPlanModalProps> = ({
  isOpen,
  onClose,
  currentX,
  currentZ,
}) => {
  const [waypoints, setWaypoints] = useState<Waypoint[]>(() => loadFlightPlan());
  const [newName, setNewName] = useState('');
  const [newX, setNewX] = useState('3000');
  const [newZ, setNewZ] = useState('-2000');
  const [newAlt, setNewAlt] = useState('3500');

  if (!isOpen) return null;

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newName.trim() || `Wegpunkt ${waypoints.length + 1}`;
    const x = Number(newX) || 0;
    const z = Number(newZ) || 0;
    const altitudeFt = Number(newAlt) || 3000;
    const next = [...waypoints, { id: `wp-${Date.now()}`, name, x, z, altitudeFt }];
    setWaypoints(next);
    saveFlightPlan(next);
    setNewName('');
  };

  const handleRemove = (id: string) => {
    const next = waypoints.filter((w) => w.id !== id);
    const updated = next.length > 0 ? next : [...DEFAULT_WAYPOINTS];
    setWaypoints(updated);
    saveFlightPlan(updated);
  };

  const handleReset = () => {
    setWaypoints([...DEFAULT_WAYPOINTS]);
    saveFlightPlan([...DEFAULT_WAYPOINTS]);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 bg-slate-800/80 border-b border-slate-700">
          <div className="flex items-center space-x-3">
            <div className="p-2 bg-sky-500/20 text-sky-400 rounded-xl">
              <Route className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-white tracking-wide">VFR-Flugplan & Wegpunkte</h2>
              <p className="text-xs text-slate-400">Plane deine Alpen-Route mit automatischer Kurs- & Distanzberechnung</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-slate-700/50 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1">
          {/* Waypoints List */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-200">Aktive Routenpunkte ({waypoints.length})</h3>
              <button
                type="button"
                onClick={handleReset}
                className="text-xs text-sky-400 hover:text-sky-300 underline"
              >
                Standard-Alpenroute laden
              </button>
            </div>

            <div className="space-y-2">
              {waypoints.map((wp, idx) => {
                const dx = wp.x - currentX;
                const dz = wp.z - currentZ;
                const distM = Math.sqrt(dx * dx + dz * dz);
                const distNm = (distM / 1852).toFixed(1);
                const rad = Math.atan2(dx, -dz);
                let bearing = Math.round((rad * 180) / Math.PI);
                if (bearing < 0) bearing += 360;

                return (
                  <div
                    key={wp.id}
                    className="p-3 bg-slate-800/80 border border-slate-700 rounded-xl flex items-center justify-between"
                  >
                    <div className="flex items-center space-x-3">
                      <div className="w-7 h-7 bg-sky-500/20 text-sky-400 rounded-lg flex items-center justify-center font-bold text-xs">
                        {idx + 1}
                      </div>
                      <div>
                        <h4 className="font-semibold text-white text-sm">{wp.name}</h4>
                        <p className="text-xs text-slate-400">
                          Höhe: <span className="text-slate-200">{wp.altitudeFt} ft</span> · X: {wp.x}m, Z: {wp.z}m
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center space-x-4">
                      <div className="text-right">
                        <div className="text-xs font-bold text-amber-400 flex items-center justify-end">
                          <Navigation className="w-3 h-3 mr-1" /> {bearing}°
                        </div>
                        <div className="text-[11px] text-slate-400 flex items-center justify-end">
                          <Compass className="w-3 h-3 mr-1" /> {distNm} NM
                        </div>
                      </div>
                      {waypoints.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemove(wp.id)}
                          className="p-2 text-rose-400 hover:bg-rose-500/20 rounded-lg transition-colors"
                          title="Wegpunkt löschen"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Add Waypoint Form */}
          <form onSubmit={handleAdd} className="p-4 bg-slate-800/50 border border-slate-700 rounded-xl space-y-3">
            <h3 className="text-sm font-semibold text-slate-200">Neuen Wegpunkt hinzufügen</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <input
                type="text"
                placeholder="Bezeichnung (z.B. Gipfel)"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-sm text-white focus:outline-none focus:border-sky-500"
              />
              <input
                type="number"
                placeholder="X-Koordinate (m)"
                value={newX}
                onChange={(e) => setNewX(e.target.value)}
                className="px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-sm text-white focus:outline-none focus:border-sky-500"
              />
              <input
                type="number"
                placeholder="Z-Koordinate (m)"
                value={newZ}
                onChange={(e) => setNewZ(e.target.value)}
                className="px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-sm text-white focus:outline-none focus:border-sky-500"
              />
              <input
                type="number"
                placeholder="Höhe (ft)"
                value={newAlt}
                onChange={(e) => setNewAlt(e.target.value)}
                className="px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-sm text-white focus:outline-none focus:border-sky-500"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                className="flex items-center px-4 py-2 bg-sky-600 hover:bg-sky-500 text-white font-medium text-sm rounded-xl transition-colors shadow-lg shadow-sky-600/20"
              >
                <Plus className="w-4 h-4 mr-1.5" /> Wegpunkt hinzufügen
              </button>
            </div>
          </form>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-800/60 border-t border-slate-700 flex justify-end">
          <button
            onClick={onClose}
            className="px-5 py-2 bg-sky-600 hover:bg-sky-500 text-white font-medium text-sm rounded-xl transition-colors shadow-lg shadow-sky-600/20"
          >
            Fertig
          </button>
        </div>
      </div>
    </div>
  );
};
