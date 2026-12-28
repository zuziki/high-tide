import type {
  AyanamshaId,
  BodyId,
  CalcSettings,
  OrbConfig,
  OrbPresetId,
  PlanetId,
} from '../../types/astro';

export const SIGNS = [
  { name: 'Aries', abbr: 'Ari', glyph: '♈', element: 'fire', modality: 'cardinal', ruler: 'mars' as PlanetId },
  { name: 'Taurus', abbr: 'Tau', glyph: '♉', element: 'earth', modality: 'fixed', ruler: 'venus' as PlanetId },
  { name: 'Gemini', abbr: 'Gem', glyph: '♊', element: 'air', modality: 'mutable', ruler: 'mercury' as PlanetId },
  { name: 'Cancer', abbr: 'Can', glyph: '♋', element: 'water', modality: 'cardinal', ruler: 'moon' as PlanetId },
  { name: 'Leo', abbr: 'Leo', glyph: '♌', element: 'fire', modality: 'fixed', ruler: 'sun' as PlanetId },
  { name: 'Virgo', abbr: 'Vir', glyph: '♍', element: 'earth', modality: 'mutable', ruler: 'mercury' as PlanetId },
  { name: 'Libra', abbr: 'Lib', glyph: '♎', element: 'air', modality: 'cardinal', ruler: 'venus' as PlanetId },
  { name: 'Scorpio', abbr: 'Sco', glyph: '♏', element: 'water', modality: 'fixed', ruler: 'mars' as PlanetId },
  { name: 'Sagittarius', abbr: 'Sag', glyph: '♐', element: 'fire', modality: 'mutable', ruler: 'jupiter' as PlanetId },
  { name: 'Capricorn', abbr: 'Cap', glyph: '♑', element: 'earth', modality: 'cardinal', ruler: 'saturn' as PlanetId },
  { name: 'Aquarius', abbr: 'Aqu', glyph: '♒', element: 'air', modality: 'fixed', ruler: 'saturn' as PlanetId },
  { name: 'Pisces', abbr: 'Pis', glyph: '♓', element: 'water', modality: 'mutable', ruler: 'jupiter' as PlanetId },
] as const;

export const BODY_META: Record<
  BodyId,
  { name: string; abbr: string; glyph: string; isAngle: boolean; isLuminary: boolean; isOuter: boolean; isPersonal: boolean }
> = {
  sun: { name: 'Sun', abbr: 'Sun', glyph: '☉', isAngle: false, isLuminary: true, isOuter: false, isPersonal: true },
  moon: { name: 'Moon', abbr: 'Mon', glyph: '☽', isAngle: false, isLuminary: true, isOuter: false, isPersonal: true },
  mercury: { name: 'Mercury', abbr: 'Mer', glyph: '☿', isAngle: false, isLuminary: false, isOuter: false, isPersonal: true },
  venus: { name: 'Venus', abbr: 'Ven', glyph: '♀', isAngle: false, isLuminary: false, isOuter: false, isPersonal: true },
  mars: { name: 'Mars', abbr: 'Mar', glyph: '♂', isAngle: false, isLuminary: false, isOuter: false, isPersonal: true },
  jupiter: { name: 'Jupiter', abbr: 'Jup', glyph: '♃', isAngle: false, isLuminary: false, isOuter: true, isPersonal: false },
  saturn: { name: 'Saturn', abbr: 'Sat', glyph: '♄', isAngle: false, isLuminary: false, isOuter: true, isPersonal: false },
  uranus: { name: 'Uranus', abbr: 'Ura', glyph: '♅', isAngle: false, isLuminary: false, isOuter: true, isPersonal: false },
  neptune: { name: 'Neptune', abbr: 'Nep', glyph: '♆', isAngle: false, isLuminary: false, isOuter: true, isPersonal: false },
  pluto: { name: 'Pluto', abbr: 'Plu', glyph: '♇', isAngle: false, isLuminary: false, isOuter: true, isPersonal: false },
  chiron: { name: 'Chiron', abbr: 'Chi', glyph: '⚷', isAngle: false, isLuminary: false, isOuter: true, isPersonal: false },
  northNode: { name: 'North Node', abbr: 'NN', glyph: '☊', isAngle: false, isLuminary: false, isOuter: true, isPersonal: false },
  southNode: { name: 'South Node', abbr: 'SN', glyph: '☋', isAngle: false, isLuminary: false, isOuter: true, isPersonal: false },
  asc: { name: 'Ascendant', abbr: 'ASC', glyph: 'Asc', isAngle: true, isLuminary: false, isOuter: false, isPersonal: true },
  mc: { name: 'Midheaven', abbr: 'MC', glyph: 'MC', isAngle: true, isLuminary: false, isOuter: false, isPersonal: true },
  dsc: { name: 'Descendant', abbr: 'DSC', glyph: 'Dsc', isAngle: true, isLuminary: false, isOuter: false, isPersonal: true },
  ic: { name: 'Imum Coeli', abbr: 'IC', glyph: 'IC', isAngle: true, isLuminary: false, isOuter: false, isPersonal: true },
};

export const PLANET_IDS: PlanetId[] = [
  'sun',
  'moon',
  'mercury',
  'venus',
  'mars',
  'jupiter',
  'saturn',
  'uranus',
  'neptune',
  'pluto',
  'chiron',
  'northNode',
  'southNode',
];

export const CORE_NATAL_BODIES: BodyId[] = [
  'sun',
  'moon',
  'mercury',
  'venus',
  'mars',
  'jupiter',
  'saturn',
  'uranus',
  'neptune',
  'pluto',
  'asc',
  'mc',
];

export const OUTER_PLANETS: PlanetId[] = [
  'jupiter',
  'saturn',
  'uranus',
  'neptune',
  'pluto',
];

export const TRIGGER_PLANETS: PlanetId[] = [
  'sun',
  'mercury',
  'venus',
  'mars',
  'jupiter',
  'saturn',
  'uranus',
  'neptune',
  'pluto',
];

export const DEFAULT_CALC_SETTINGS: CalcSettings = {
  zodiac: 'tropical',
  ayanamsha: 'lahiri',
  nodeMode: 'true',
  houseSystem: 'whole_sign',
};

export const ORB_PRESETS: Record<Exclude<OrbPresetId, 'custom'>, OrbConfig> = {
  razor: {
    quincunx: 1.0,
    sextileBase: 1.5,
    hardAspect: 1.0,
    grandTrine: 1.5,
    eclipse: 1.0,
    station: 1.0,
    eclipseEcho: 1.0,
  },
  standard: {
    quincunx: 1.5,
    sextileBase: 2.5,
    hardAspect: 2.0,
    grandTrine: 2.5,
    eclipse: 1.5,
    station: 1.5,
    eclipseEcho: 1.25,
  },
  research: {
    quincunx: 2.5,
    sextileBase: 3.5,
    hardAspect: 3.5,
    grandTrine: 4.0,
    eclipse: 2.5,
    station: 2.5,
    eclipseEcho: 2.0,
  },
};

export const ASPECT_NAMES: Record<number, { name: string; glyph: string }> = {
  0: { name: 'Conjunction', glyph: '☌' },
  60: { name: 'Sextile', glyph: '⚹' },
  90: { name: 'Square', glyph: '□' },
  120: { name: 'Trine', glyph: '△' },
  150: { name: 'Quincunx', glyph: '⚻' },
  180: { name: 'Opposition', glyph: '☍' },
};

// Ayanamsha values at J2000.0 (2000-01-01T12:00:00Z) in degrees
export const AYANAMSHA_J2000: Record<AyanamshaId, { label: string; degAtJ2000: number }> = {
  lahiri: { label: 'Lahiri (Chitrapaksha)', degAtJ2000: 23.853055 },
  fagan_bradley: { label: 'Fagan-Bradley', degAtJ2000: 24.7364 },
  raman: { label: 'B.V. Raman', degAtJ2000: 22.4119 },
};

export function normalizeDeg(deg: number): number {
  const m = deg % 360;
  return m < 0 ? m + 360 : m;
}

export function angularDistance(a: number, b: number): number {
  const diff = Math.abs(normalizeDeg(a) - normalizeDeg(b));
  return diff > 180 ? 360 - diff : diff;
}

export function signedAngleDiff(target: number, source: number): number {
  let d = normalizeDeg(target - source);
  if (d > 180) d -= 360;
  return d;
}

export function aspectOrb(lonA: number, lonB: number, aspectDeg: number): number {
  return Math.abs(angularDistance(lonA, lonB) - aspectDeg);
}

export function formatDegree(deg: number, includeSeconds = false): string {
  const norm = normalizeDeg(deg);
  const signIdx = Math.floor(norm / 30);
  const inSign = norm - signIdx * 30;
  const d = Math.floor(inSign);
  const minFloat = (inSign - d) * 60;
  const m = Math.floor(minFloat);
  const s = Math.round((minFloat - m) * 60);
  const sign = SIGNS[signIdx];
  const mm = String(m).padStart(2, '0');
  if (includeSeconds) {
    const ss = String(s === 60 ? 0 : s).padStart(2, '0');
    return `${d}°${mm}'${ss}" ${sign.abbr}`;
  }
  return `${d}°${mm}' ${sign.abbr}`;
}

export function formatDegreeWithGlyph(deg: number): string {
  const norm = normalizeDeg(deg);
  const signIdx = Math.floor(norm / 30);
  const inSign = norm - signIdx * 30;
  const d = Math.floor(inSign);
  const m = Math.floor((inSign - d) * 60);
  const sign = SIGNS[signIdx];
  return `${d}°${String(m).padStart(2, '0')}' ${sign.glyph} ${sign.abbr}`;
}

export function formatOrb(orbDeg: number): string {
  const abs = Math.abs(orbDeg);
  const d = Math.floor(abs);
  const m = Math.round((abs - d) * 60);
  if (m === 60) {
    return `${d + 1}°00'`;
  }
  return `${d}°${String(m).padStart(2, '0')}'`;
}

export function ordinalHouse(house: number): string {
  const suffixes: Record<number, string> = { 1: 'st', 2: 'nd', 3: 'rd' };
  const suffix = house >= 11 && house <= 13 ? 'th' : suffixes[house % 10] ?? 'th';
  return `${house}${suffix}`;
}
