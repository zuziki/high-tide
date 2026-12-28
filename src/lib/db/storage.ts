import Dexie, { type Table } from 'dexie';
import type {
  CalcSettings,
  ChartRecord,
  EventAnnotation,
} from '../../types/astro';
import { DEFAULT_CALC_SETTINGS } from '../astro/constants';

interface PrefRow {
  key: string;
  value: unknown;
}

class HighTideDB extends Dexie {
  charts!: Table<ChartRecord, string>;
  annotations!: Table<EventAnnotation, string>;
  prefs!: Table<PrefRow, string>;

  constructor() {
    super('high-tide-local-v1');
    this.version(1).stores({
      charts: 'id, name, birthDate, *tags, updatedAt',
      annotations: 'id, chartId, pinId, starred, updatedAt',
      prefs: 'key',
    });
  }
}

export const db = new HighTideDB();

/**
 * Curated Rodden-rated starter charts so first-time users immediately see
 * real Yods, T-Squares, release points, eclipses, and certainty badges.
 */
export const STARTER_CHARTS: ChartRecord[] = [
  {
    id: 'sample-frida-kahlo',
    name: 'Frida Kahlo',
    birthDate: '1907-07-06',
    birthTime: '08:30',
    certainty: 'exact',
    roddenRating: 'A',
    city: 'Coyoacán, Mexico City',
    country: 'Mexico',
    latitude: 19.3467,
    longitude: -99.1617,
    timezone: 'America/Mexico_City',
    tags: ['Sample', 'Research'],
    notes: 'Rodden A · Rich Cardinal T-Square & dynamic Mars/Uranus triggers.',
    createdAt: 1700000001000,
    updatedAt: 1700000001000,
  },
  {
    id: 'sample-carl-jung',
    name: 'Carl Gustav Jung',
    birthDate: '1875-07-26',
    birthTime: '19:32',
    certainty: 'exact',
    roddenRating: 'AA',
    city: 'Kesswil',
    country: 'Switzerland',
    latitude: 47.595,
    longitude: 9.322,
    timezone: 'Europe/Zurich',
    tags: ['Sample', 'Research'],
    notes: 'Rodden AA · Fixed axis & tight outer-planet configurations.',
    createdAt: 1700000002000,
    updatedAt: 1700000002000,
  },
  {
    id: 'sample-nikola-tesla',
    name: 'Nikola Tesla',
    birthDate: '1856-07-10',
    birthTime: '00:00',
    certainty: 'approx',
    roddenRating: 'B',
    city: 'Smiljan',
    country: 'Croatia',
    latitude: 44.564,
    longitude: 15.318,
    timezone: 'Europe/Zagreb',
    tags: ['Sample', 'Research'],
    notes: 'Rodden B (approx midnight) · Demonstrates approximate birth-time caution badges.',
    createdAt: 1700000003000,
    updatedAt: 1700000003000,
  },
];

export async function initializeLibrary(): Promise<ChartRecord[]> {
  const count = await db.charts.count();
  if (count === 0) {
    await db.charts.bulkPut(STARTER_CHARTS);
  }
  const all = await db.charts.toArray();
  return all.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

export async function saveChart(chart: ChartRecord): Promise<void> {
  await db.charts.put({ ...chart, updatedAt: Date.now() });
}

export async function bulkImportCharts(
  incoming: ChartRecord[]
): Promise<{ imported: number; duplicates: number }> {
  const existing = await db.charts.toArray();
  const existingKeys = new Set(
    existing.map((c) => `${c.name.toLowerCase().trim()}::${c.birthDate}::${c.birthTime}`)
  );

  const toAdd: ChartRecord[] = [];
  let duplicates = 0;
  for (const c of incoming) {
    const key = `${c.name.toLowerCase().trim()}::${c.birthDate}::${c.birthTime}`;
    if (existingKeys.has(key)) {
      duplicates++;
      continue;
    }
    existingKeys.add(key);
    toAdd.push(c);
  }

  if (toAdd.length > 0) {
    await db.charts.bulkPut(toAdd);
  }
  return { imported: toAdd.length, duplicates };
}

export async function deleteChart(chartId: string): Promise<void> {
  await db.charts.delete(chartId);
  await db.annotations.where('chartId').equals(chartId).delete();
}

export async function loadAnnotationsForChart(
  chartId: string
): Promise<Record<string, EventAnnotation>> {
  const rows = await db.annotations.where('chartId').equals(chartId).toArray();
  const map: Record<string, EventAnnotation> = {};
  for (const r of rows) {
    map[r.pinId] = r;
  }
  return map;
}

export async function upsertAnnotation(
  chartId: string,
  pinId: string,
  patch: Partial<Pick<EventAnnotation, 'starred' | 'note'>>
): Promise<EventAnnotation> {
  const id = `${chartId}::${pinId}`;
  const existing = await db.annotations.get(id);
  const next: EventAnnotation = {
    id,
    chartId,
    pinId,
    starred: patch.starred ?? existing?.starred ?? false,
    note: patch.note ?? existing?.note ?? '',
    updatedAt: Date.now(),
  };
  await db.annotations.put(next);
  return next;
}

export async function loadCalcSettings(): Promise<CalcSettings> {
  const row = await db.prefs.get('calcSettings');
  if (row && typeof row.value === 'object' && row.value) {
    return { ...DEFAULT_CALC_SETTINGS, ...(row.value as Partial<CalcSettings>) };
  }
  return DEFAULT_CALC_SETTINGS;
}

export async function saveCalcSettings(settings: CalcSettings): Promise<void> {
  await db.prefs.put({ key: 'calcSettings', value: settings });
}

export async function exportFullBackupJson(): Promise<string> {
  const charts = await db.charts.toArray();
  const annotations = await db.annotations.toArray();
  const calcSettings = await loadCalcSettings();
  return JSON.stringify(
    {
      app: 'high-tide',
      version: 1,
      exportedAt: new Date().toISOString(),
      calcSettings,
      charts,
      annotations,
    },
    null,
    2
  );
}

export async function restoreFullBackupJson(jsonText: string): Promise<number> {
  const parsed = JSON.parse(jsonText);
  if (Array.isArray(parsed?.charts)) {
    await db.charts.bulkPut(parsed.charts);
  }
  if (Array.isArray(parsed?.annotations)) {
    await db.annotations.bulkPut(parsed.annotations);
  }
  if (parsed?.calcSettings) {
    await saveCalcSettings(parsed.calcSettings);
  }
  return Array.isArray(parsed?.charts) ? parsed.charts.length : 0;
}
