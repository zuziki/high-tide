import cityTimezones from 'city-timezones';

export interface CityMatch {
  city: string;
  province: string;
  country: string;
  latitude: number;
  longitude: number;
  timezone: string;
  pop: number;
  displayLabel: string;
}

interface RawCity {
  city: string;
  province?: string;
  country: string;
  lat: number;
  lng: number;
  timezone: string;
  pop?: number;
}

let cachedCities: CityMatch[] | null = null;

function loadCityIndex(): CityMatch[] {
  if (cachedCities) return cachedCities;
  const raw = (cityTimezones.cityMapping ?? []) as RawCity[];
  cachedCities = raw
    .filter((c) => c.city && typeof c.lat === 'number' && typeof c.lng === 'number' && c.timezone)
    .map((c) => {
      const parts = [c.city, c.province && c.province !== c.city ? c.province : '', c.country].filter(Boolean);
      return {
        city: c.city,
        province: c.province ?? '',
        country: c.country,
        latitude: Number(c.lat),
        longitude: Number(c.lng),
        timezone: c.timezone,
        pop: Number(c.pop ?? 0),
        displayLabel: parts.join(', '),
      };
    })
    .sort((a, b) => b.pop - a.pop);
  return cachedCities;
}

/**
 * Fast offline city search with prefix priority and population ranking.
 */
export function searchCities(query: string, limit = 10): CityMatch[] {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  const all = loadCityIndex();

  const exactStarts: CityMatch[] = [];
  const contains: CityMatch[] = [];

  for (const c of all) {
    const cityLower = c.city.toLowerCase();
    const fullLower = c.displayLabel.toLowerCase();
    if (cityLower.startsWith(q)) {
      exactStarts.push(c);
    } else if (fullLower.includes(q)) {
      contains.push(c);
    }
    if (exactStarts.length >= limit && contains.length >= limit) break;
  }

  return [...exactStarts, ...contains].slice(0, limit);
}

/**
 * Attempts to resolve a free-text city/place string (e.g. "Prague, Czechia" or "Vienna")
 * to coordinates and timezone offline.
 */
export function lookupCityBestEffort(placeText: string): CityMatch | null {
  const cleaned = placeText.trim();
  if (!cleaned) return null;
  const firstSegment = cleaned.split(',')[0].trim();
  const matches = searchCities(cleaned, 5);
  if (matches.length > 0) return matches[0];
  if (firstSegment !== cleaned) {
    const fallback = searchCities(firstSegment, 5);
    if (fallback.length > 0) return fallback[0];
  }
  return null;
}

/**
 * Fallback timezone approximation from longitude when no IANA timezone is available.
 */
export function approximateTimezoneFromLon(lon: number): string {
  const offsetHours = Math.round(lon / 15);
  const sign = offsetHours >= 0 ? '+' : '-';
  const absH = String(Math.abs(offsetHours)).padStart(2, '0');
  return `UTC${sign}${absH}:00`;
}
