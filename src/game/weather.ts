import type { WeatherPreset, WeatherState } from './types';

export const WEATHER_PRESETS: Record<Exclude<WeatherPreset, 'live'>, WeatherState> = {
  clear: {
    windSpeedMs: 1.5,
    windDirDeg: 260,
    turbulence: 0.05,
    temperatureC: 16,
    conditionLabel: 'Klar · Schwachwind',
    source: 'preset',
    precipitation: 'none',
    fogDensity: 0.000095,
  },
  alpine_breeze: {
    windSpeedMs: 5.5,
    windDirDeg: 245,
    turbulence: 0.35,
    temperatureC: 11,
    conditionLabel: 'Alpenbrise · Thermik',
    source: 'preset',
    precipitation: 'none',
    fogDensity: 0.00012,
  },
  crosswind: {
    windSpeedMs: 11.0,
    windDirDeg: 350,
    turbulence: 0.65,
    temperatureC: 8,
    conditionLabel: 'Starker Seitenwind',
    source: 'preset',
    precipitation: 'none',
    fogDensity: 0.00015,
  },
  storm_rain: {
    windSpeedMs: 13.5,
    windDirDeg: 315,
    turbulence: 0.82,
    temperatureC: 6,
    conditionLabel: 'Gewitter & Starkregen',
    source: 'preset',
    precipitation: 'rain',
    fogDensity: 0.00026,
  },
  snow_fog: {
    windSpeedMs: 6.2,
    windDirDeg: 220,
    turbulence: 0.38,
    temperatureC: -4,
    conditionLabel: 'Schneefall · CAT-III Nebel',
    source: 'preset',
    precipitation: 'snow',
    fogDensity: 0.00068,
  },
};

export async function fetchLiveWeather(lat: number, lng: number): Promise<{
  weather?: WeatherState;
  error?: string;
}> {
  try {
    const res = await fetch(`/api/weather?lat=${encodeURIComponent(lat.toFixed(4))}&lng=${encodeURIComponent(lng.toFixed(4))}`);
    const data = await res.json();
    if (!res.ok) {
      return { error: data?.error || `Wetter-API Fehler (${res.status})` };
    }
    const label = String(data.conditionLabel ?? 'Live-Wetter');
    const lower = label.toLowerCase();
    const precip: 'none' | 'rain' | 'snow' =
      lower.includes('schnee') || lower.includes('snow')
        ? 'snow'
        : lower.includes('regen') || lower.includes('rain') || lower.includes('gewitter') || lower.includes('storm')
          ? 'rain'
          : 'none';
    const fogDensity =
      lower.includes('nebel') || lower.includes('fog')
        ? 0.00058
        : precip !== 'none'
          ? 0.00024
          : 0.00011;
    return {
      weather: {
        windSpeedMs: Number(data.windSpeedMs ?? 0),
        windDirDeg: Number(data.windDirDeg ?? 0),
        turbulence: Number(data.turbulence ?? 0.15),
        temperatureC: Number(data.temperatureC ?? 15),
        conditionLabel: label,
        source: 'google_weather',
        precipitation: precip,
        fogDensity,
      },
    };
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : 'Live-Wetter nicht erreichbar',
    };
  }
}
