import Papa from 'papaparse';
import type {
  BirthTimeCertainty,
  ChartRecord,
  RoddenRating,
} from '../../types/astro';
import { approximateTimezoneFromLon, lookupCityBestEffort } from '../geo/cities';

export { parseSfchtDatabase } from './sfcht';

export interface ImportSummary {
  format: 'csv' | 'json' | 'aaf' | 'adb_xml' | 'sfcht';
  charts: ChartRecord[];
  unknownTimeCount: number;
  skippedRows: number;
  warnings: string[];
}

export interface CsvPreview {
  headers: string[];
  sampleRows: Record<string, string>[];
  totalRows: number;
  suggestedMapping: CsvColumnMapping;
}

export interface CsvColumnMapping {
  name: string;
  birthDate: string;
  birthTime: string;
  city: string;
  country: string;
  latitude: string;
  longitude: string;
  timezone: string;
  roddenRating: string;
  tags: string;
}

/**
 * Automatically maps Rodden Ratings (AA/A/B/C/DD/X) to High Tide's BirthTimeCertainty.
 */
export function roddenToCertainty(
  ratingRaw: string | undefined,
  hasTime: boolean
): { rodden: RoddenRating; certainty: BirthTimeCertainty } {
  const clean = (ratingRaw || '').trim().toUpperCase();
  if (clean === 'AA' || clean === 'A') {
    return { rodden: clean, certainty: hasTime ? 'exact' : 'unknown' };
  }
  if (clean === 'B') {
    return { rodden: 'B', certainty: hasTime ? 'approx' : 'unknown' };
  }
  if (clean === 'C' || clean === 'DD' || clean === 'X') {
    return { rodden: clean, certainty: 'unknown' };
  }
  return { rodden: '', certainty: hasTime ? 'exact' : 'unknown' };
}

function makeChartId(name: string, birthDate: string, idx: number): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 28);
  return `imp-${slug || 'chart'}-${birthDate}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Normalizes flexible date formats (YYYY-MM-DD, DD.MM.YYYY, MM/DD/YYYY, DD MMM YYYY) -> YYYY-MM-DD.
 */
export function normalizeDateString(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;

  // ISO YYYY-MM-DD or YYYY/MM/DD
  const iso = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (iso) {
    return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  }

  // European DD.MM.YYYY (used in AAF)
  const eu = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (eu) {
    return `${eu[3]}-${eu[2].padStart(2, '0')}-${eu[1].padStart(2, '0')}`;
  }

  // US MM/DD/YYYY
  const us = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (us) {
    const a = parseInt(us[1], 10);
    const b = parseInt(us[2], 10);
    const [m, d] = a > 12 ? [b, a] : [a, b];
    return `${us[3]}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }

  // Fallback JS Date parser
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    const y = parsed.getUTCFullYear();
    const m = String(parsed.getUTCMonth() + 1).padStart(2, '0');
    const d = String(parsed.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return null;
}

/**
 * Normalizes HH:mm, HH:mm:ss, 2:30 PM -> HH:mm (24h). Returns '' if unknown/missing.
 */
export function normalizeTimeString(raw: string | undefined): string {
  const s = (raw || '').trim();
  if (!s || /^(unknown|unk|n\/a|\?|-+|none)$/i.test(s)) return '';

  const m = s.match(/^(\d{1,2})[:.h](\d{2})(?::\d{2})?\s*(am|pm)?$/i);
  if (!m) return '';
  let h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  const mer = m[3]?.toLowerCase();
  if (mer === 'pm' && h < 12) h += 12;
  if (mer === 'am' && h === 12) h = 0;
  if (h < 0 || h > 23 || min < 0 || min > 59) return '';
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

/**
 * Parses decimal or DMS coordinates like "50n05", "14e26", "40.7128", "-74.006", "51°30'N".
 */
export function parseCoordinate(raw: string | number | undefined): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  const s = String(raw ?? '').trim();
  if (!s) return null;

  const num = Number(s);
  if (Number.isFinite(num)) return num;

  // AAF / ADB style: 47n22 or 08e32 or 47n22'10
  const dmsLetter = s.match(/^(\d{1,3})\s*([nNsSeEwW])\s*(\d{1,2})(?:[':\s]?(\d{1,2}))?$/);
  if (dmsLetter) {
    const deg = parseInt(dmsLetter[1], 10);
    const hemi = dmsLetter[2].toUpperCase();
    const min = parseInt(dmsLetter[3], 10);
    const sec = parseInt(dmsLetter[4] || '0', 10);
    const val = deg + min / 60 + sec / 3600;
    return hemi === 'S' || hemi === 'W' ? -val : val;
  }

  // Degree-minute-hemi: 51°30'N or 51 30 N
  const trailing = s.match(/^(\d{1,3})[°:\s]+(\d{1,2})(?:[':\s]+(\d{1,2}))?\s*([nNsSeEwW])$/);
  if (trailing) {
    const deg = parseInt(trailing[1], 10);
    const min = parseInt(trailing[2], 10);
    const sec = parseInt(trailing[3] || '0', 10);
    const hemi = trailing[4].toUpperCase();
    const val = deg + min / 60 + sec / 3600;
    return hemi === 'S' || hemi === 'W' ? -val : val;
  }

  return null;
}

/**
 * Inspects a CSV file to return headers, preview rows, and auto-detected column mapping.
 */
export function inspectCsv(text: string): CsvPreview {
  const parsed = Papa.parse<Record<string, string>>(text, {
    header: true,
    skipEmptyLines: true,
  });

  const headers = parsed.meta.fields ?? [];
  const rows = parsed.data ?? [];

  const findCol = (patterns: RegExp[]): string => {
    for (const p of patterns) {
      const hit = headers.find((h) => p.test(h.trim().toLowerCase()));
      if (hit) return hit;
    }
    return '';
  };

  return {
    headers,
    sampleRows: rows.slice(0, 5),
    totalRows: rows.length,
    suggestedMapping: {
      name: findCol([/^name$/, /full.?name/, /client/, /person/, /label/, /title/, /subject/]),
      birthDate: findCol([/birth.?date/, /^date$/, /^dob$/, /born/]),
      birthTime: findCol([/birth.?time/, /^time$/, /tob/, /hour/]),
      city: findCol([/^city$/, /place/, /location/, /town/, /birth.?place/]),
      country: findCol([/^country$/, /nation/, /state/]),
      latitude: findCol([/^lat/, /latitude/]),
      longitude: findCol([/^lon/, /^lng/, /longitude/]),
      timezone: findCol([/time.?zone/, /^tz$/, /zone/, /offset/]),
      roddenRating: findCol([/rodden/, /rating/, /certainty/, /accuracy/]),
      tags: findCol([/^tags?$/, /category/, /group/, /folder/]),
    },
  };
}

/**
 * Parses CSV text using the user-confirmed or auto-detected column mapping.
 */
export function parseCsvWithMapping(
  text: string,
  mapping: CsvColumnMapping,
  defaultTag = 'Imported'
): ImportSummary {
  const parsed = Papa.parse<Record<string, string>>(text, {
    header: true,
    skipEmptyLines: true,
  });

  const charts: ChartRecord[] = [];
  const warnings: string[] = [];
  let unknownTimeCount = 0;
  let skippedRows = 0;
  const now = Date.now();

  parsed.data.forEach((row, idx) => {
    const rawName = (mapping.name ? row[mapping.name] : '')?.trim();
    const rawDate = (mapping.birthDate ? row[mapping.birthDate] : '')?.trim();
    const birthDate = normalizeDateString(rawDate || '');
    if (!birthDate) {
      skippedRows++;
      return;
    }

    const name = rawName || `Chart ${idx + 1}`;
    const rawTime = mapping.birthTime ? row[mapping.birthTime] : '';
    const birthTime = normalizeTimeString(rawTime);
    const rawRodden = mapping.roddenRating ? row[mapping.roddenRating] : '';
    const { rodden, certainty } = roddenToCertainty(rawRodden, Boolean(birthTime));
    if (certainty === 'unknown') unknownTimeCount++;

    const cityRaw = (mapping.city ? row[mapping.city] : '')?.trim() || '';
    const countryRaw = (mapping.country ? row[mapping.country] : '')?.trim() || '';
    let lat = parseCoordinate(mapping.latitude ? row[mapping.latitude] : undefined);
    let lon = parseCoordinate(mapping.longitude ? row[mapping.longitude] : undefined);
    let tz = (mapping.timezone ? row[mapping.timezone] : '')?.trim() || '';

    // Offline city fallback if coordinates or timezone are missing
    if ((lat === null || lon === null || !tz) && cityRaw) {
      const match = lookupCityBestEffort([cityRaw, countryRaw].filter(Boolean).join(', '));
      if (match) {
        if (lat === null) lat = match.latitude;
        if (lon === null) lon = match.longitude;
        if (!tz) tz = match.timezone;
      }
    }

    if (lat === null) lat = 0;
    if (lon === null) lon = 0;
    if (!tz) tz = approximateTimezoneFromLon(lon);

    const rawTags = (mapping.tags ? row[mapping.tags] : '')?.trim();
    const tags = rawTags
      ? rawTags
          .split(/[;|,]/)
          .map((t) => t.trim())
          .filter(Boolean)
      : [defaultTag];

    charts.push({
      id: makeChartId(name, birthDate, idx),
      name,
      birthDate,
      birthTime,
      certainty,
      roddenRating: rodden || undefined,
      city: cityRaw || `${lat.toFixed(2)}, ${lon.toFixed(2)}`,
      country: countryRaw || undefined,
      latitude: lat,
      longitude: lon,
      timezone: tz,
      tags,
      createdAt: now,
      updatedAt: now,
    });
  });

  if (skippedRows > 0) {
    warnings.push(`Skipped ${skippedRows} row(s) with missing or unrecognized birth dates.`);
  }

  return {
    format: 'csv',
    charts,
    unknownTimeCount,
    skippedRows,
    warnings,
  };
}

/**
 * Parses JSON chart arrays or High Tide backup files.
 */
export function parseJsonDatabase(text: string): ImportSummary {
  const raw = JSON.parse(text);
  const list: Record<string, unknown>[] = Array.isArray(raw)
    ? raw
    : Array.isArray(raw?.charts)
      ? raw.charts
      : [];

  const charts: ChartRecord[] = [];
  let unknownTimeCount = 0;
  let skippedRows = 0;
  const now = Date.now();

  list.forEach((item, idx) => {
    const birthDate = normalizeDateString(
      String(item.birthDate ?? item.date ?? item.dob ?? '')
    );
    if (!birthDate) {
      skippedRows++;
      return;
    }
    const name = String(item.name ?? item.label ?? `Chart ${idx + 1}`).trim();
    const birthTime = normalizeTimeString(String(item.birthTime ?? item.time ?? ''));
    const roddenRaw = String(item.roddenRating ?? item.rodden ?? item.rating ?? '');
    const explicitCert = item.certainty as BirthTimeCertainty | undefined;
    const mapped = roddenToCertainty(roddenRaw, Boolean(birthTime));
    const certainty: BirthTimeCertainty =
      explicitCert === 'exact' ||
      explicitCert === 'rounded_5m' ||
      explicitCert === 'approx' ||
      explicitCert === 'unknown'
        ? explicitCert
        : mapped.certainty;

    if (certainty === 'unknown') unknownTimeCount++;

    let lat = parseCoordinate(item.latitude as string | number | undefined);
    let lon = parseCoordinate((item.longitude ?? item.lng) as string | number | undefined);
    let tz = String(item.timezone ?? item.tz ?? '').trim();
    const city = String(item.city ?? item.place ?? '').trim();

    if ((lat === null || lon === null || !tz) && city) {
      const m = lookupCityBestEffort(city);
      if (m) {
        if (lat === null) lat = m.latitude;
        if (lon === null) lon = m.longitude;
        if (!tz) tz = m.timezone;
      }
    }

    lat = lat ?? 0;
    lon = lon ?? 0;
    if (!tz) tz = approximateTimezoneFromLon(lon);

    const tags = Array.isArray(item.tags)
      ? item.tags.map(String)
      : ['Imported'];

    charts.push({
      id: typeof item.id === 'string' && item.id ? item.id : makeChartId(name, birthDate, idx),
      name,
      birthDate,
      birthTime,
      certainty,
      roddenRating: mapped.rodden || undefined,
      city: city || `${lat.toFixed(2)}, ${lon.toFixed(2)}`,
      country: item.country ? String(item.country) : undefined,
      latitude: lat,
      longitude: lon,
      timezone: tz,
      tags,
      notes: item.notes ? String(item.notes) : undefined,
      createdAt: Number(item.createdAt) || now,
      updatedAt: now,
    });
  });

  return {
    format: 'json',
    charts,
    unknownTimeCount,
    skippedRows,
    warnings: skippedRows > 0 ? [`Skipped ${skippedRows} entries missing valid birthDate.`] : [],
  };
}

/**
 * Parses Astrological Exchange Format (.aaf) plain-text files.
 * Standard AAF block:
 *   #A93:LastName,FirstName,Gender,DD.MM.YYYY,HH:MM,Place,Country
 *   #B93:JD,Lat(47n22),Lon(08e32),TZ(1h00),DST
 *   #ZNAM:... / #SRC:... (optional Rodden rating)
 */
export function parseAafDatabase(text: string): ImportSummary {
  const lines = text.split(/\r?\n/);
  const charts: ChartRecord[] = [];
  let unknownTimeCount = 0;
  let skippedRows = 0;
  const now = Date.now();

  let currentA: string[] | null = null;
  let currentB: string[] | null = null;
  let currentRodden = '';

  const flush = (idx: number) => {
    if (!currentA) return;
    const last = (currentA[0] || '').trim();
    const first = (currentA[1] || '').trim();
    const name = [first, last].filter(Boolean).join(' ') || `AAF Chart ${idx + 1}`;
    const birthDate = normalizeDateString(currentA[3] || '');
    if (!birthDate) {
      skippedRows++;
      currentA = null;
      currentB = null;
      currentRodden = '';
      return;
    }

    const birthTime = normalizeTimeString(currentA[4] || '');
    const city = (currentA[5] || '').trim();
    const country = (currentA[6] || '').trim();
    const { rodden, certainty } = roddenToCertainty(currentRodden, Boolean(birthTime));
    if (certainty === 'unknown') unknownTimeCount++;

    let lat = currentB ? parseCoordinate(currentB[1]) : null;
    let lon = currentB ? parseCoordinate(currentB[2]) : null;
    let tz = '';

    // Parse AAF timezone field e.g. "1h00" or "-5h00" or "2h00e"
    if (currentB && currentB[3]) {
      const tzMatch = currentB[3].trim().match(/^([+-]?)(\d{1,2})[h:](\d{2})([ew]?)$/i);
      if (tzMatch) {
        let sign = tzMatch[1] === '-' || tzMatch[4].toLowerCase() === 'w' ? -1 : 1;
        let h = parseInt(tzMatch[2], 10);
        const m = parseInt(tzMatch[3], 10);
        // Add DST flag if #B93 field 4 is 'd' or '1'
        const dstFlag = (currentB[4] || '').trim().toLowerCase();
        if (dstFlag === 'd' || dstFlag === '1' || dstFlag === 's') {
          h += sign >= 0 ? 1 : -1;
        }
        const totalMin = sign * (Math.abs(h) * 60 + m);
        const outSign = totalMin >= 0 ? '+' : '-';
        const absMin = Math.abs(totalMin);
        tz = `UTC${outSign}${String(Math.floor(absMin / 60)).padStart(2, '0')}:${String(absMin % 60).padStart(2, '0')}`;
      }
    }

    if ((lat === null || lon === null || !tz) && city) {
      const match = lookupCityBestEffort([city, country].filter(Boolean).join(', '));
      if (match) {
        if (lat === null) lat = match.latitude;
        if (lon === null) lon = match.longitude;
        if (!tz) tz = match.timezone;
      }
    }

    lat = lat ?? 0;
    lon = lon ?? 0;
    if (!tz) tz = approximateTimezoneFromLon(lon);

    charts.push({
      id: makeChartId(name, birthDate, idx),
      name,
      birthDate,
      birthTime,
      certainty,
      roddenRating: rodden || undefined,
      city: city || `${lat.toFixed(2)}, ${lon.toFixed(2)}`,
      country: country || undefined,
      latitude: lat,
      longitude: lon,
      timezone: tz,
      tags: ['AAF'],
      createdAt: now,
      updatedAt: now,
    });

    currentA = null;
    currentB = null;
    currentRodden = '';
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) return;
    if (line.startsWith('#A93:')) {
      flush(idx);
      currentA = line.slice(5).split(',');
    } else if (line.startsWith('#B93:')) {
      currentB = line.slice(5).split(',');
    } else if (line.startsWith('#SRC:') || line.startsWith('#COM:')) {
      const m = line.match(/\b(AA|DD|A|B|C|X)\b/);
      if (m && !currentRodden) currentRodden = m[1];
    }
  });
  flush(lines.length);

  return {
    format: 'aaf',
    charts,
    unknownTimeCount,
    skippedRows,
    warnings: [],
  };
}

/**
 * Parses Astro-Databank / Astro.com XML export files (<adb_entry> elements).
 */
export function parseAdbXmlDatabase(text: string): ImportSummary {
  const parser = new DOMParser();
  const doc = parser.parseFromString(text, 'application/xml');
  const entries = Array.from(doc.querySelectorAll('adb_entry, entry, chart'));

  const charts: ChartRecord[] = [];
  let unknownTimeCount = 0;
  let skippedRows = 0;
  const now = Date.now();

  entries.forEach((el, idx) => {
    const getText = (sel: string) => el.querySelector(sel)?.textContent?.trim() || '';
    const getAttr = (sel: string, attr: string) =>
      el.querySelector(sel)?.getAttribute(attr)?.trim() || '';

    const name =
      getText('name') ||
      getText('sflname') ||
      el.getAttribute('name') ||
      `ADB Chart ${idx + 1}`;

    const bdata = el.querySelector('bdata');
    const year = getAttr('bdate', 'year') || getText('year');
    const month = getAttr('bdate', 'month') || getText('month');
    const day = getAttr('bdate', 'day') || getText('day');
    const rawDate =
      year && month && day
        ? `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
        : getText('bdate') || getText('date');

    const birthDate = normalizeDateString(rawDate);
    if (!birthDate) {
      skippedRows++;
      return;
    }

    const rawTime = getText('btime') || getText('time');
    const birthTime = normalizeTimeString(rawTime);
    const roddenRaw =
      getText('roddenrating') ||
      getAttr('roddenrating', 'value') ||
      bdata?.getAttribute('rodden') ||
      '';
    const { rodden, certainty } = roddenToCertainty(roddenRaw, Boolean(birthTime));
    if (certainty === 'unknown') unknownTimeCount++;

    const city = getText('place') || getText('city');
    const country = getText('country');
    let lat = parseCoordinate(getAttr('place', 'slati') || getText('latitude') || getText('lat'));
    let lon = parseCoordinate(getAttr('place', 'slong') || getText('longitude') || getText('lon'));
    let tz = getAttr('btime', 'stmerid') || getText('timezone');

    if (tz && /^[+-]?\d{1,2}h\d{2}/i.test(tz)) {
      tz = tz.replace('h', ':');
      if (!tz.startsWith('UTC')) tz = `UTC${tz.startsWith('+') || tz.startsWith('-') ? '' : '+'}${tz}`;
    }

    if ((lat === null || lon === null || !tz) && city) {
      const m = lookupCityBestEffort([city, country].filter(Boolean).join(', '));
      if (m) {
        if (lat === null) lat = m.latitude;
        if (lon === null) lon = m.longitude;
        if (!tz) tz = m.timezone;
      }
    }

    lat = lat ?? 0;
    lon = lon ?? 0;
    if (!tz) tz = approximateTimezoneFromLon(lon);

    charts.push({
      id: makeChartId(name, birthDate, idx),
      name,
      birthDate,
      birthTime,
      certainty,
      roddenRating: rodden || undefined,
      city: city || `${lat.toFixed(2)}, ${lon.toFixed(2)}`,
      country: country || undefined,
      latitude: lat,
      longitude: lon,
      timezone: tz,
      tags: ['Astro-Databank'],
      createdAt: now,
      updatedAt: now,
    });
  });

  return {
    format: 'adb_xml',
    charts,
    unknownTimeCount,
    skippedRows,
    warnings: [],
  };
}

/**
 * Detects file format from filename extension or text content.
 */
export function detectImportFormat(
  filename: string,
  text: string
): 'csv' | 'json' | 'aaf' | 'adb_xml' {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.aaf')) return 'aaf';
  if (lower.endsWith('.xml')) return 'adb_xml';
  const trimmed = text.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) return 'json';
  if (trimmed.includes('#A93:')) return 'aaf';
  if (trimmed.startsWith('<')) return 'adb_xml';
  return 'csv';
}
