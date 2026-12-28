import type { ChartRecord, RoddenRating } from '../../types/astro';
import { approximateTimezoneFromLon } from '../geo/cities';
import type { ImportSummary } from './index';
import { roddenToCertainty } from './index';

const HEADER_SIZE = 86;
const MAIN_RECORD_SIZE = 296;
const SUB_RECORD_SIZE = 115;

const utf8FatalDecoder = new TextDecoder('utf-8', { fatal: true });
const cp1252Decoder = new TextDecoder('windows-1252');

/**
 * Decode fixed/variable string bytes from .SFcht.
 * Tries strict UTF-8 first (macOS Astro Gold Unicode/Czech diacritics)
 * and falls back to Windows-1252 (Solar Fire).
 */
function decodeSfText(bytes: Uint8Array): string {
  const cleaned: number[] = [];
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b !== 0) cleaned.push(b);
  }
  if (cleaned.length === 0) return '';
  const arr = new Uint8Array(cleaned);
  let decoded: string;
  try {
    decoded = utf8FatalDecoder.decode(arr);
  } catch {
    decoded = cp1252Decoder.decode(arr);
  }
  return decoded.replace(/ +$/, '').trim();
}

function readNotesBlock(
  view: DataView,
  bytes: Uint8Array,
  pos: number
): { notes: string; consumed: number } {
  if (pos + 4 > bytes.length) {
    throw new Error(`Unexpected end of .SFcht file reading notes length at byte ${pos}.`);
  }
  const len = view.getUint32(pos, true);
  if (pos + 4 + len > bytes.length) {
    throw new Error(
      `Unexpected end of .SFcht file reading notes body (${len} bytes at byte ${pos + 4}).`
    );
  }
  const notes = len > 0 ? decodeSfText(bytes.subarray(pos + 4, pos + 4 + len)) : '';
  return { notes, consumed: 4 + len };
}

function extractRoddenFromText(sourceRating: string, notes: string): RoddenRating {
  const candidates = [sourceRating, notes].filter(Boolean);
  for (const text of candidates) {
    // Explicit "Rodden Rating: AA" / "RR: B" / standalone token at start of sourceRating
    const explicit = text.match(/\b(?:rodden(?:\s+rating)?|rr)\s*[:=-]?\s*(AA|DD|A|B|C|X)\b/i);
    if (explicit) return explicit[1].toUpperCase() as RoddenRating;
    const leading = text.trim().match(/^(AA|DD|A|B|C|X)(?:\b|[\s,:-])/);
    if (leading) return leading[1].toUpperCase() as RoddenRating;
  }
  return '';
}

function looksUntimed(
  hour: number,
  minute: number,
  second: number,
  tzAbbrev: string,
  sourceRating: string,
  rodden: RoddenRating
): boolean {
  if (hour > 23 || minute > 59) return true;
  if (/^(unk|\?|none)$/i.test(tzAbbrev.trim())) return true;
  if (/\b(unknown\s*time|no\s*time|untimed|time\s*unknown)\b/i.test(sourceRating)) {
    return true;
  }
  if (rodden === 'X' && hour === 12 && minute === 0 && second === 0) {
    return true;
  }
  return false;
}

function formatUtcOffsetMinutes(offsetMinutes: number): string {
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMinutes);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return `UTC${sign}${hh}:${mm}`;
}

/**
 * Parses a Solar Fire v6+ / Astro Gold binary chart collection (.SFcht) file
 * 100% client-side into High Tide ChartRecords.
 */
export function parseSfchtDatabase(
  buffer: ArrayBuffer,
  sourceFilename?: string
): ImportSummary {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < HEADER_SIZE) {
    throw new Error(
      `File is too small (${bytes.length} bytes) to be a valid .SFcht file.`
    );
  }

  const view = new DataView(buffer);
  const version = view.getUint16(0, true);
  const declaredCount = view.getUint16(82, true);

  if (version === 0 || version > 20) {
    throw new Error(
      `Unrecognized .SFcht header version (${version}). Make sure this is a Solar Fire v6+ or Astro Gold .SFcht file.`
    );
  }

  // Derive a clean tag from filename stem (skip generic names)
  let fileTag = 'Astro Gold';
  if (sourceFilename) {
    const stem = sourceFilename.replace(/\.sfcht$/i, '').trim();
    if (stem && !/^(charts|my charts|default)$/i.test(stem)) {
      fileTag = stem;
    }
  }

  const charts: ChartRecord[] = [];
  const warnings: string[] = [];
  let unknownTimeCount = 0;
  let skippedRows = 0;
  let pos = HEADER_SIZE;
  const now = Date.now();

  for (let i = 0; i < declaredCount; i++) {
    if (pos + MAIN_RECORD_SIZE > bytes.length) {
      break;
    }

    const marker = view.getUint16(pos, true);
    if (marker !== 0x0101) {
      throw new Error(
        `Unexpected record marker 0x${marker.toString(16).padStart(4, '0')} at record #${
          i + 1
        } (byte ${pos}). Expected 0x0101.`
      );
    }

    const name = decodeSfText(bytes.subarray(pos + 2, pos + 52)) || `Chart ${i + 1}`;
    const city = decodeSfText(bytes.subarray(pos + 52, pos + 72));
    const region = decodeSfText(bytes.subarray(pos + 72, pos + 92));

    // Solar Fire stores +West longitude; flip sign to standard +East
    const rawLonSf = view.getFloat32(pos + 92, true);
    const rawLat = view.getFloat32(pos + 96, true);
    const lon =
      Number.isFinite(rawLonSf) && Math.abs(rawLonSf) <= 180
        ? Number((rawLonSf === 0 ? 0 : -rawLonSf).toFixed(4))
        : 0;
    const lat =
      Number.isFinite(rawLat) && Math.abs(rawLat) <= 90
        ? Number(rawLat.toFixed(4))
        : 0;

    const year = view.getInt16(pos + 100, true);
    const month = bytes[pos + 102];
    const day = bytes[pos + 103];
    const hour = bytes[pos + 104];
    const minute = bytes[pos + 105];
    const second = bytes[pos + 106];

    // Solar Fire stores +West timezone offset in hours; flip to standard UTC offset minutes
    const rawTzSf = view.getFloat32(pos + 107, true);
    const tzAbbrev = decodeSfText(bytes.subarray(pos + 111, pos + 116));
    const isLmt = bytes[pos + 116] === 1;
    const sourceRating = decodeSfText(bytes.subarray(pos + 118, pos + 150));
    const subChartCount = view.getUint32(pos + 292, true);

    let cursor = pos + MAIN_RECORD_SIZE;
    for (let s = 0; s < subChartCount; s++) {
      if (cursor + SUB_RECORD_SIZE + 4 > bytes.length) {
        throw new Error(
          `Unexpected end of .SFcht file reading sub-chart #${s + 1} for "${name}".`
        );
      }
      cursor += SUB_RECORD_SIZE;
      const subNotes = readNotesBlock(view, bytes, cursor);
      cursor += subNotes.consumed;
    }

    const mainNotes = readNotesBlock(view, bytes, cursor);
    cursor += mainNotes.consumed;
    pos = cursor;

    const validDate =
      year >= 1 && year <= 3000 && month >= 1 && month <= 12 && day >= 1 && day <= 31;
    if (!validDate) {
      skippedRows++;
      warnings.push(`Skipped "${name}" with invalid date (${year}-${month}-${day}).`);
      continue;
    }

    const birthDate = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(
      day
    ).padStart(2, '0')}`;

    const extractedRodden = extractRoddenFromText(sourceRating, mainNotes.notes);
    const untimed = looksUntimed(hour, minute, second, tzAbbrev, sourceRating, extractedRodden);
    const birthTime = untimed
      ? ''
      : `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;

    const { rodden, certainty } = roddenToCertainty(extractedRodden, !untimed);
    if (certainty === 'unknown') unknownTimeCount++;

    let utcOffsetMinutes = Number.isFinite(rawTzSf) ? Math.round(-rawTzSf * 60) : 0;
    if (isLmt && utcOffsetMinutes === 0 && lon !== 0) {
      utcOffsetMinutes = Math.round(lon * 4);
    }
    const timezone = Number.isFinite(rawTzSf)
      ? formatUtcOffsetMinutes(utcOffsetMinutes)
      : approximateTimezoneFromLon(lon);

    const slug = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 28);

    charts.push({
      id: `sfcht-${slug || 'chart'}-${birthDate}-${i}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      birthDate,
      birthTime,
      certainty,
      roddenRating: rodden || undefined,
      city: city || `${lat.toFixed(2)}, ${lon.toFixed(2)}`,
      country: region || undefined,
      latitude: lat,
      longitude: lon,
      timezone,
      tags: [fileTag],
      notes: mainNotes.notes || sourceRating || undefined,
      createdAt: now,
      updatedAt: now,
    });
  }

  return {
    format: 'sfcht',
    charts,
    unknownTimeCount,
    skippedRows,
    warnings,
  };
}
