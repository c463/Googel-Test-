import React, { useRef, useState } from 'react';

interface TouchFlightControlsProps {
  visible: boolean;
  throttle: number;
  onThrottleChange: (val: number) => void;
  onTouchInput: (partial: Partial<{ pitch: number; roll: number; yaw: number; brakes: boolean }>) => void;
}

const STICK_RADIUS = 52;
const DEADZONE = 0.08;

function applyDeadzone(val: number): number {
  const abs = Math.abs(val);
  if (abs < DEADZONE) return 0;
  return Math.sign(val) * ((abs - DEADZONE) / (1 - DEADZONE));
}

export const TouchFlightControls: React.FC<TouchFlightControlsProps> = ({
  visible,
  throttle,
  onThrottleChange,
  onTouchInput,
}) => {
  const stickRef = useRef<HTMLDivElement>(null);
  const stickPointerId = useRef<number | null>(null);
  const throttleTrackRef = useRef<HTMLDivElement>(null);
  const throttlePointerId = useRef<number | null>(null);

  const [puck, setPuck] = useState({ x: 0, y: 0, active: false });
  const [rudderState, setRudderState] = useState<-1 | 0 | 1>(0);
  const [brakeHeld, setBrakeHeld] = useState(false);

  if (!visible) return null;

  const updateStick = (clientX: number, clientY: number) => {
    const el = stickRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > STICK_RADIUS) {
      dx = (dx / dist) * STICK_RADIUS;
      dy = (dy / dist) * STICK_RADIUS;
    }
    setPuck({ x: dx, y: dy, active: true });
    // Classic aircraft stick: pull DOWN (+dy) = nose up (+pitch), push UP (-dy) = nose down (-pitch)
    onTouchInput({
      roll: applyDeadzone(dx / STICK_RADIUS),
      pitch: applyDeadzone(dy / STICK_RADIUS),
    });
  };

  const resetStick = () => {
    stickPointerId.current = null;
    setPuck({ x: 0, y: 0, active: false });
    onTouchInput({ pitch: 0, roll: 0 });
  };

  const updateThrottle = (clientY: number) => {
    const el = throttleTrackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ratio = 1 - (clientY - rect.top) / rect.height;
    onThrottleChange(Math.max(0, Math.min(1, ratio)));
  };

  const setRudder = (dir: -1 | 0 | 1) => {
    setRudderState(dir);
    onTouchInput({ yaw: dir });
  };

  const setBrake = (held: boolean) => {
    setBrakeHeld(held);
    onTouchInput({ brakes: held });
  };

  const throttlePct = Math.round(throttle * 100);

  return (
    <>
      {/* Left thumb zone: Vertical Throttle Lever + Rudder + Brake */}
      <div
        className="pointer-events-auto fixed z-20 flex items-end gap-3"
        style={{
          left: 'max(14px, env(safe-area-inset-left))',
          bottom: 'max(16px, env(safe-area-inset-bottom))',
        }}
      >
        {/* Vertical Throttle Quadrant */}
        <div
          className="flex flex-col items-center rounded-xl border border-slate-400/25 px-2.5 py-2.5 select-none"
          style={{ backgroundColor: 'rgba(9, 17, 28, 0.74)' }}
        >
          <div className="text-[10px] font-semibold tracking-wider text-slate-300 uppercase mb-1">
            Schub
          </div>
          <div
            ref={throttleTrackRef}
            role="slider"
            aria-label="Touch-Schubhebel"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={throttlePct}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              throttlePointerId.current = e.pointerId;
              updateThrottle(e.clientY);
            }}
            onPointerMove={(e) => {
              if (throttlePointerId.current === e.pointerId) {
                updateThrottle(e.clientY);
              }
            }}
            onPointerUp={(e) => {
              if (throttlePointerId.current === e.pointerId) {
                throttlePointerId.current = null;
              }
            }}
            onPointerCancel={() => {
              throttlePointerId.current = null;
            }}
            onLostPointerCapture={() => {
              throttlePointerId.current = null;
            }}
            className="relative w-12 h-36 rounded-lg bg-slate-900/90 border border-slate-600/60 touch-none cursor-ns-resize flex items-center justify-center"
          >
            {/* Detent marks */}
            <div className="absolute inset-x-2 top-3 h-px bg-slate-600/60" />
            <div className="absolute inset-x-2 top-1/2 h-px bg-slate-600/60" />
            <div className="absolute inset-x-2 bottom-3 h-px bg-slate-600/60" />
            {/* Fill bar */}
            <div
              className="absolute bottom-0 left-0 right-0 rounded-b-lg bg-amber-500/35 pointer-events-none"
              style={{ height: `${throttlePct}%` }}
            />
            {/* Physical lever handle */}
            <div
              className="absolute left-1 right-1 h-6 rounded bg-amber-400 border border-amber-200 shadow-lg flex items-center justify-center pointer-events-none"
              style={{ bottom: `calc(${throttlePct * 0.82}% + 2px)` }}
            >
              <div className="w-6 h-0.5 bg-slate-900/60 rounded" />
            </div>
          </div>
          <div className="hud-num text-xs font-bold text-amber-300 mt-1.5 w-10 text-center">
            {throttlePct}%
          </div>
        </div>

        {/* Rudder L/R & Brake cluster */}
        <div className="flex flex-col gap-2">
          <button
            type="button"
            tabIndex={-1}
            aria-label="Radbremse halten"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              setBrake(true);
            }}
            onPointerUp={() => setBrake(false)}
            onPointerCancel={() => setBrake(false)}
            onLostPointerCapture={() => setBrake(false)}
            onPointerLeave={() => {
              if (brakeHeld) setBrake(false);
            }}
            className={`h-11 px-4 rounded-lg border text-xs font-bold tracking-wider uppercase touch-none transition-colors ${
              brakeHeld
                ? 'bg-red-500 text-white border-red-300'
                : 'text-slate-100 border-slate-400/25 active:bg-red-600'
            }`}
            style={brakeHeld ? undefined : { backgroundColor: 'rgba(9, 17, 28, 0.74)' }}
          >
            Bremse
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              tabIndex={-1}
              aria-label="Seitenruder links"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                setRudder(-1);
              }}
              onPointerUp={() => setRudder(0)}
              onPointerCancel={() => setRudder(0)}
              onLostPointerCapture={() => setRudder(0)}
              className={`w-12 h-12 rounded-lg border text-sm font-bold touch-none transition-colors ${
                rudderState === -1
                  ? 'bg-sky-500 text-slate-950 border-sky-200'
                  : 'text-slate-100 border-slate-400/25'
              }`}
              style={rudderState === -1 ? undefined : { backgroundColor: 'rgba(9, 17, 28, 0.74)' }}
            >
              L
            </button>
            <button
              type="button"
              tabIndex={-1}
              aria-label="Seitenruder rechts"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                setRudder(1);
              }}
              onPointerUp={() => setRudder(0)}
              onPointerCancel={() => setRudder(0)}
              onLostPointerCapture={() => setRudder(0)}
              className={`w-12 h-12 rounded-lg border text-sm font-bold touch-none transition-colors ${
                rudderState === 1
                  ? 'bg-sky-500 text-slate-950 border-sky-200'
                  : 'text-slate-100 border-slate-400/25'
              }`}
              style={rudderState === 1 ? undefined : { backgroundColor: 'rgba(9, 17, 28, 0.74)' }}
            >
              R
            </button>
          </div>
        </div>
      </div>

      {/* Right thumb zone: Virtual Flight Stick (Yoke) */}
      <div
        className="pointer-events-auto fixed z-20 flex flex-col items-center gap-1"
        style={{
          right: 'max(14px, env(safe-area-inset-right))',
          bottom: 'max(16px, env(safe-area-inset-bottom))',
        }}
      >
        <div
          ref={stickRef}
          role="application"
          aria-label="Virtueller Steuerknüppel"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            stickPointerId.current = e.pointerId;
            updateStick(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (stickPointerId.current === e.pointerId) {
              updateStick(e.clientX, e.clientY);
            }
          }}
          onPointerUp={(e) => {
            if (stickPointerId.current === e.pointerId) {
              resetStick();
            }
          }}
          onPointerCancel={() => resetStick()}
          onLostPointerCapture={() => resetStick()}
          className="relative w-36 h-36 rounded-full border-2 border-slate-300/35 touch-none flex items-center justify-center shadow-xl"
          style={{ backgroundColor: 'rgba(9, 17, 28, 0.68)' }}
        >
          {/* Crosshair guide lines */}
          <div className="absolute inset-x-4 top-1/2 h-px bg-slate-400/25 pointer-events-none" />
          <div className="absolute inset-y-4 left-1/2 w-px bg-slate-400/25 pointer-events-none" />
          {/* Inner neutral ring */}
          <div className="w-14 h-14 rounded-full border border-slate-400/25 pointer-events-none" />
          {/* Directional micro labels */}
          <span className="absolute top-1.5 text-[9px] font-mono text-slate-300/80 pointer-events-none">
            TIEF
          </span>
          <span className="absolute bottom-1.5 text-[9px] font-mono text-amber-300/90 pointer-events-none">
            HOCH
          </span>
          <span className="absolute left-2 text-[9px] font-mono text-slate-300/80 pointer-events-none">
            L
          </span>
          <span className="absolute right-2 text-[9px] font-mono text-slate-300/80 pointer-events-none">
            R
          </span>
          {/* Draggable stick puck */}
          <div
            className={`absolute w-14 h-14 rounded-full border-2 flex items-center justify-center shadow-2xl pointer-events-none ${
              puck.active
                ? 'bg-amber-400 border-white'
                : 'bg-slate-200/90 border-amber-400'
            }`}
            style={{
              transform: `translate(${puck.x}px, ${puck.y}px)`,
            }}
          >
            <div className="w-3 h-3 rounded-full bg-slate-900" />
          </div>
        </div>
        <span className="text-[10px] font-medium tracking-wider uppercase text-slate-200 hud-stroke">
          Steuerknüppel
        </span>
      </div>
    </>
  );
};
