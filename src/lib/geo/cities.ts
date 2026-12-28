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
  source?: 'geonames' | 'offline';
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

interface OpenMeteoGeoResult {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  country?: string;
  country_code?: string;
  admin1?: string;
  admin2?: string;
  timezone?: string;
  population?: number;
}

let cachedCities: (CityMatch & { normCity: string; normFull: string })[] | null = null;
const remoteCache = new Map<string, CityMatch[]>();

function normalizeText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function loadCityIndex(): (CityMatch & { normCity: string; normFull: string })[] {
  if (cachedCities) return cachedCities;
  const raw = (cityTimezones.cityMapping ?? []) as RawCity[];
  cachedCities = raw
    .filter((c) => c.city && typeof c.lat === 'number' && typeof c.lng === 'number' && c.timezone)
    .map((c) => {
      const parts = [
        c.city,
        c.province && c.province !== c.city ? c.province : '',
        c.country,
      ].filter(Boolean);
      const displayLabel = parts.join(', ');
      return {
        city: c.city,
        province: c.province ?? '',
        country: c.country,
        latitude: Number(c.lat),
        longitude: Number(c.lng),
        timezone: c.timezone,
        pop: Number(c.pop ?? 0),
        displayLabel,
        source: 'offline' as const,
        normCity: normalizeText(c.city),
        normFull: normalizeText(displayLabel),
      };
    })
    .sort((a, b) => b.pop - a.pop);
  return cachedCities;
}

/**
 * Instant diacritic-normalized offline city search (used for immediate suggestions,
 * offline mode, and batch CSV/AAF imports).
 */
export function searchCities(query: string, limit = 10): CityMatch[] {
  const q = normalizeText(query);
  if (q.length < 2) return [];
  const all = loadCityIndex();
  const tokens = q.split(/[\s,]+/).filter(Boolean);
  const first = tokens[0];

  const exactStarts: CityMatch[] = [];
  const contains: CityMatch[] = [];

  for (const c of all) {
    if (tokens.length === 1) {
      if (c.normCity.startsWith(first)) {
        exactStarts.push(c);
      } else if (c.normFull.includes(first)) {
        contains.push(c);
      }
    } else if (tokens.every((t) => c.normFull.includes(t))) {
      if (c.normCity.startsWith(first)) exactStarts.push(c);
      else contains.push(c);
    }
    if (exactStarts.length >= limit && contains.length >= limit) break;
  }

  return [...exactStarts, ...contains].slice(0, limit);
}

/**
 * Full worldwide place search via Open-Meteo Geocoding API (backed by GeoNames,
 * covering towns, small cities, and villages globally with exact coordinates and IANA timezone).
 * Falls back cleanly to the offline index if offline or rate-limited.
 */
export async function searchCitiesWorldwide(
  query: string,
  limit = 12,
  signal?: AbortSignal
): Promise<CityMatch[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const cacheKey = `${normalizeText(trimmed)}::${limit}`;
  const cached = remoteCache.get(cacheKey);
  if (cached) return cached;

  const offlineMatches = searchCities(trimmed, limit);

  try {
    // Open-Meteo expects the place name; if the user typed "City, Country", search primary token and filter by country/region
    const segments = trimmed.split(',').map((s) => s.trim()).filter(Boolean);
    const searchName = segments[0] || trimmed;
    const regionFilter = segments.length > 1 ? normalizeText(segments.slice(1).join(' ')) : '';

    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
      searchName
    )}&count=${regionFilter ? 25 : limit}&language=en&format=json`;

    const res = await fetch(url, { signal });
    if (!res.ok) return offlineMatches;

    const data = (await res.json()) as { results?: OpenMeteoGeoResult[] };
    const rawResults = data.results ?? [];

    let remoteMatches: CityMatch[] = rawResults
      .filter((r) => typeof r.latitude === 'number' && typeof r.longitude === 'number')
      .map((r) => {
        const province = r.admin1 && r.admin1 !== r.name ? r.admin1 : '';
        const country = r.country ?? r.country_code ?? '';
        const parts = [r.name, province, country].filter(Boolean);
        return {
          city: r.name,
          province,
          country,
          latitude: Number(r.latitude),
          longitude: Number(r.longitude),
          timezone: r.timezone || approximateTimezoneFromLon(r.longitude),
          pop: Number(r.population ?? 0),
          displayLabel: parts.join(', '),
          source: 'geonames' as const,
        };
      });

    if (regionFilter) {
      const filtered = remoteMatches.filter((m) =>
        normalizeText(`${m.province} ${m.country}`).includes(regionFilter)
      );
      if (filtered.length > 0) {
        remoteMatches = filtered;
      }
    }

    // Merge remote GeoNames results first, deduplicating any near-identical offline matches
    const merged: CityMatch[] = [...remoteMatches.slice(0, limit)];
    for (const off of offlineMatches) {
      if (merged.length >= limit) break;
      const dup = merged.some(
        (m) =>
          Math.abs(m.latitude - off.latitude) < 0.15 &&
          Math.abs(m.longitude - off.longitude) < 0.15
      );
      if (!dup) merged.push(off);
    }

    remoteCache.set(cacheKey, merged);
    return merged;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return offlineMatches;
  }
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
