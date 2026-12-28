import type {
  BodyId,
  CalcSettings,
  ChartRecord,
  EclipseEvent,
  NatalChartData,
  OrbConfig,
  PassGroup,
  PatternKind,
  PlanetId,
  SensitivePoint,
  SetupBand,
  TimelineResult,
  TriggerPin,
  HotspotBucket,
} from '../../types/astro';
import {
  ASPECT_NAMES,
  BODY_META,
  OUTER_PLANETS,
  TRIGGER_PLANETS,
  aspectOrb,
  formatDegree,
  formatOrb,
  normalizeDeg,
  ordinalHouse,
} from './constants';
import {
  computeAnnualProfection,
  computeNatalChart,
  computeProgressedPositions,
  getPlanetLongitude,
  getPlanetSpeed,
} from './ephemeris';
import { eclipseKindLabel, eclipseShortBadge, scanEclipses } from './eclipses';
import {
  compileBaseSensitivePoints,
  describeBodyContext,
  detectNatalPatterns,
  detectNatalTwoBodyAnchors,
  getActiveNatalBodies,
  shortMidpoint,
} from './patterns';

const DAY_MS = 86_400_000;
const PAD_DAYS = 95; // Lookaround padding so year-edge Rx passes still get accurate 1/3, 2/3, 3/3 numbering

// Curated high-signal sky conjunction pairs:
// Outer–Outer, Mars–Outer, Venus–Outer, Sun–Outer, plus Venus–Mars, Sun–Mars, and Sun–Venus (cazimi).
// Only surfaced when the conjunction lands in tight hard aspect to an active natal point.
const SKY_CONJUNCTION_PAIRS: [PlanetId, PlanetId][] = [
  ['jupiter', 'saturn'],
  ['jupiter', 'uranus'],
  ['jupiter', 'neptune'],
  ['jupiter', 'pluto'],
  ['saturn', 'uranus'],
  ['saturn', 'neptune'],
  ['saturn', 'pluto'],
  ['uranus', 'neptune'],
  ['uranus', 'pluto'],
  ['neptune', 'pluto'],
  ['mars', 'jupiter'],
  ['mars', 'saturn'],
  ['mars', 'uranus'],
  ['mars', 'neptune'],
  ['mars', 'pluto'],
  ['venus', 'jupiter'],
  ['venus', 'saturn'],
  ['venus', 'uranus'],
  ['venus', 'neptune'],
  ['venus', 'pluto'],
  ['venus', 'mars'],
  ['sun', 'jupiter'],
  ['sun', 'saturn'],
  ['sun', 'uranus'],
  ['sun', 'neptune'],
  ['sun', 'pluto'],
  ['sun', 'mars'],
  ['sun', 'venus'],
];

const HEAVY_OUTER_PLANETS: PlanetId[] = ['saturn', 'uranus', 'neptune', 'pluto'];

export interface ScanOptions {
  year: number;
  orbs: OrbConfig;
  settings: CalcSettings;
  includeGrandTrine: boolean;
  includeProgressions: boolean;
  includeEclipses: boolean;
  includeStations: boolean;
  includeTransitConjunctions?: boolean;
  includeOuterHardTransits?: boolean;
  includeChiron?: boolean;
  includeTransitingMoon: boolean;
  moonRangeStart?: Date;
  moonRangeEnd?: Date;
}

interface DailySampleGrid {
  startMs: number;
  dayCount: number;
  lons: Record<PlanetId, Float64Array>;
}

const MAX_CACHE_ENTRIES = 8;
const dailyGridCache = new Map<string, DailySampleGrid>();
const eclipseCache = new Map<string, EclipseEvent[]>();

function makeYearSettingsKey(year: number, settings: CalcSettings): string {
  return `${year}::${settings.zodiac}::${settings.ayanamsha}::${settings.nodeMode}`;
}

function getCachedDailyGrid(
  year: number,
  startMs: number,
  dayCount: number,
  settings: CalcSettings
): DailySampleGrid {
  const key = makeYearSettingsKey(year, settings);
  const hit = dailyGridCache.get(key);
  if (hit && hit.startMs === startMs && hit.dayCount === dayCount) {
    return hit;
  }

  const lons = {} as Record<PlanetId, Float64Array>;
  const planets: PlanetId[] = [...TRIGGER_PLANETS, 'chiron'];
  for (const p of planets) {
    const arr = new Float64Array(dayCount);
    for (let i = 0; i < dayCount; i++) {
      arr[i] = getPlanetLongitude(p, new Date(startMs + i * DAY_MS), settings);
    }
    lons[p] = arr;
  }
  const grid: DailySampleGrid = { startMs, dayCount, lons };
  if (dailyGridCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = dailyGridCache.keys().next().value;
    if (oldest) dailyGridCache.delete(oldest);
  }
  dailyGridCache.set(key, grid);
  return grid;
}

function getCachedEclipses(
  year: number,
  startUtc: Date,
  endUtc: Date,
  settings: CalcSettings
): EclipseEvent[] {
  const key = makeYearSettingsKey(year, settings);
  const hit = eclipseCache.get(key);
  if (hit) return hit;
  const list = scanEclipses(startUtc, endUtc, settings);
  if (eclipseCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = eclipseCache.keys().next().value;
    if (oldest) eclipseCache.delete(oldest);
  }
  eclipseCache.set(key, list);
  return list;
}

interface RawWindow {
  startMs: number;
  exactMs: number;
  endMs: number;
  tightestOrb: number;
}

/**
 * Finds contiguous in-orb windows from a sampled orb array, splitting into
 * separate local minima when a retrograde planet stays in orb across multiple passes,
 * then refines exact peak & orb entry/exit via continuous ephemeris search.
 */
function extractRefinedWindows(
  startMs: number,
  stepMs: number,
  sampleOrbs: number[],
  maxOrb: number,
  evalOrbAtMs: (ms: number) => number
): RawWindow[] {
  const n = sampleOrbs.length;
  const windows: RawWindow[] = [];

  // Find local minima that dip within maxOrb (or slightly above in case peak falls between samples)
  const searchThreshold = maxOrb + 0.65;
  const minimaIndices: number[] = [];

  for (let i = 1; i < n - 1; i++) {
    if (
      sampleOrbs[i] <= searchThreshold &&
      sampleOrbs[i] <= sampleOrbs[i - 1] &&
      sampleOrbs[i] < sampleOrbs[i + 1]
    ) {
      minimaIndices.push(i);
    }
  }

  for (const idx of minimaIndices) {
    // Golden-section / ternary refinement around [idx-1, idx+1]
    let lo = startMs + (idx - 1) * stepMs;
    let hi = startMs + (idx + 1) * stepMs;
    for (let iter = 0; iter < 14; iter++) {
      const m1 = lo + (hi - lo) / 3;
      const m2 = hi - (hi - lo) / 3;
      if (evalOrbAtMs(m1) < evalOrbAtMs(m2)) {
        hi = m2;
      } else {
        lo = m1;
      }
    }
    const exactMs = (lo + hi) / 2;
    const tightestOrb = evalOrbAtMs(exactMs);
    if (tightestOrb > maxOrb) continue;

    // Expand backward to find orb entry
    let backStep = Math.max(stepMs, 6 * 3600_000);
    let leftOut = exactMs;
    let guard = 0;
    while (evalOrbAtMs(leftOut) <= maxOrb && guard < 120) {
      leftOut -= backStep;
      guard++;
      // Prevent runaway overlap into adjacent retrograde pass
      if (guard > 2 && evalOrbAtMs(leftOut) < evalOrbAtMs(leftOut + backStep)) {
        leftOut += backStep;
        break;
      }
    }
    // Bisect entry between [leftOut, leftOut + backStep]
    let eLo = leftOut;
    let eHi = Math.min(exactMs, leftOut + backStep);
    for (let iter = 0; iter < 10; iter++) {
      const mid = (eLo + eHi) / 2;
      if (evalOrbAtMs(mid) <= maxOrb) eHi = mid;
      else eLo = mid;
    }
    const startHitMs = eHi;

    // Expand forward to find orb exit
    let rightOut = exactMs;
    guard = 0;
    while (evalOrbAtMs(rightOut) <= maxOrb && guard < 120) {
      rightOut += backStep;
      guard++;
      if (guard > 2 && evalOrbAtMs(rightOut) < evalOrbAtMs(rightOut - backStep)) {
        rightOut -= backStep;
        break;
      }
    }
    let xLo = Math.max(exactMs, rightOut - backStep);
    let xHi = rightOut;
    for (let iter = 0; iter < 10; iter++) {
      const mid = (xLo + xHi) / 2;
      if (evalOrbAtMs(mid) <= maxOrb) xLo = mid;
      else xHi = mid;
    }
    const endHitMs = xLo;

    // Deduplicate near-identical peaks
    const prev = windows[windows.length - 1];
    if (prev && Math.abs(prev.exactMs - exactMs) < stepMs * 1.5) {
      if (tightestOrb < prev.tightestOrb) {
        windows[windows.length - 1] = {
          startMs: startHitMs,
          exactMs,
          endMs: endHitMs,
          tightestOrb,
        };
      }
    } else {
      windows.push({
        startMs: startHitMs,
        exactMs,
        endMs: endHitMs,
        tightestOrb,
      });
    }
  }

  return windows;
}

function planetTriggerWeight(planet: PlanetId): number {
  switch (planet) {
    case 'pluto':
    case 'neptune':
    case 'uranus':
    case 'saturn':
      return 9;
    case 'jupiter':
    case 'mars':
      return 8;
    case 'sun':
      return 7;
    case 'venus':
    case 'mercury':
      return 5;
    case 'moon':
      return 2;
    default:
      return 5;
  }
}

function makePinId(parts: (string | number)[]): string {
  return parts.join('::');
}

/**
 * Full High Tide timeline engine for a chart and calendar year.
 */
export function computeTimeline(
  chart: ChartRecord,
  options: ScanOptions
): TimelineResult {
  const {
    year,
    orbs,
    settings,
    includeGrandTrine,
    includeProgressions,
    includeEclipses,
    includeStations,
    includeTransitConjunctions = true,
    includeOuterHardTransits = true,
    includeChiron = false,
    includeTransitingMoon,
  } = options;

  const rangeStart = new Date(Date.UTC(year, 0, 1, 0, 0, 0));
  const rangeEnd = new Date(Date.UTC(year, 11, 31, 23, 59, 59));
  const paddedStartMs = rangeStart.getTime() - PAD_DAYS * DAY_MS;
  const paddedEndMs = rangeEnd.getTime() + PAD_DAYS * DAY_MS;
  const dayCount = Math.ceil((paddedEndMs - paddedStartMs) / DAY_MS) + 1;

  // 1. Natal chart + Natal patterns + Annual Profection
  const natal: NatalChartData = computeNatalChart(chart, settings);
  const natalPatterns = detectNatalPatterns(natal, orbs, includeGrandTrine);
  natal.natalPatterns = natalPatterns;
  const profection = computeAnnualProfection(natal, year);

  // 2. Unified SensitivePoint table (includes Natal Nodal Axis + optional Chiron)
  const sensitivePoints: SensitivePoint[] = compileBaseSensitivePoints(
    natal,
    natalPatterns,
    orbs,
    includeChiron
  );

  // 3. Pre-sample daily transiting ephemeris over padded window (cached per year/settings)
  const grid = getCachedDailyGrid(year, paddedStartMs, dayCount, settings);

  const bands: SetupBand[] = [];
  const bandMap = new Map<string, SetupBand>();
  const allPinsWithPadding: (TriggerPin & { groupKey: string })[] = [];

  const ensureBand = (band: SetupBand) => {
    if (!bandMap.has(band.id)) {
      bandMap.set(band.id, band);
      bands.push(band);
    }
  };

  // Helper to scan a transiting planet (or optional Moon in Month view) against a target longitude
  const scanTransitsToPoint = (params: {
    planets: PlanetId[];
    targetDeg: number;
    aspectDeg: number;
    maxOrb: number;
    windowStartMs?: number;
    windowEndMs?: number;
    customOrbFromLon?: (lon: number) => number;
    onHit: (planet: PlanetId, win: RawWindow, trigLon: number, isRx: boolean) => void;
  }) => {
    const {
      planets,
      targetDeg,
      aspectDeg,
      maxOrb,
      windowStartMs,
      windowEndMs,
      customOrbFromLon,
      onHit,
    } = params;

    const evalFromLon = (lon: number) =>
      customOrbFromLon ? customOrbFromLon(lon) : aspectOrb(lon, targetDeg, aspectDeg);

    for (const planet of planets) {
      if (planet === 'moon') {
        if (!includeTransitingMoon) continue;
        const mStart = Math.max(
          windowStartMs ?? rangeStart.getTime(),
          (options.moonRangeStart ?? rangeStart).getTime()
        );
        const mEnd = Math.min(
          windowEndMs ?? rangeEnd.getTime(),
          (options.moonRangeEnd ?? rangeEnd).getTime()
        );
        if (mEnd <= mStart) continue;
        const stepMs = 3 * 3600_000; // 3-hour step for Moon
        const count = Math.ceil((mEnd - mStart) / stepMs) + 1;
        const samples: number[] = new Array(count);
        for (let i = 0; i < count; i++) {
          const ms = mStart + i * stepMs;
          samples[i] = evalFromLon(getPlanetLongitude('moon', new Date(ms), settings));
        }
        const wins = extractRefinedWindows(mStart, stepMs, samples, maxOrb, (ms) =>
          evalFromLon(getPlanetLongitude('moon', new Date(ms), settings))
        );
        for (const win of wins) {
          const trigLon = getPlanetLongitude('moon', new Date(win.exactMs), settings);
          onHit(planet, win, trigLon, false);
        }
        continue;
      }

      const arr = grid.lons[planet];
      if (!arr) continue;

      const idxStart = windowStartMs
        ? Math.max(0, Math.floor((windowStartMs - paddedStartMs) / DAY_MS) - 1)
        : 0;
      const idxEnd = windowEndMs
        ? Math.min(dayCount - 1, Math.ceil((windowEndMs - paddedStartMs) / DAY_MS) + 1)
        : dayCount - 1;
      if (idxEnd - idxStart < 2) continue;

      const sliceLen = idxEnd - idxStart + 1;
      const samples: number[] = new Array(sliceLen);
      for (let i = 0; i < sliceLen; i++) {
        samples[i] = evalFromLon(arr[idxStart + i]);
      }

      const wins = extractRefinedWindows(
        paddedStartMs + idxStart * DAY_MS,
        DAY_MS,
        samples,
        maxOrb,
        (ms) => evalFromLon(getPlanetLongitude(planet, new Date(ms), settings))
      );

      for (const win of wins) {
        if (windowStartMs && win.exactMs < windowStartMs) continue;
        if (windowEndMs && win.exactMs > windowEndMs) continue;
        const exactDate = new Date(win.exactMs);
        const trigLon = getPlanetLongitude(planet, exactDate, settings);
        const speed = getPlanetSpeed(planet, exactDate, settings);
        onHit(planet, win, trigLon, speed < 0);
      }
    }
  };

  const activeTriggers: PlanetId[] = includeTransitingMoon
    ? [...TRIGGER_PLANETS, 'moon']
    : TRIGGER_PLANETS;

  // =========================================================================
  // A. NATAL PATTERN ACTIVATIONS (Apex & Empty-Leg / Boomerang Release Point)
  // =========================================================================
  for (const pat of natalPatterns) {
    const bandId = `band-natpat-${pat.id}`;
    const releaseStr =
      pat.releaseDegree !== undefined
        ? `${pat.kind === 't_square' ? 'Empty leg' : 'Release'}: ${formatDegree(pat.releaseDegree)}`
        : `Tightest natal orb: ${formatOrb(pat.maxOrb)}`;

    const pendingPins: (TriggerPin & { groupKey: string })[] = [];

    // Apex activation (0°)
    if (pat.apex) {
      const apexPos = natal.bodies[pat.apex];
      const orbLim = pat.kind === 'yod' || pat.kind === 'boomerang' ? orbs.quincunx : orbs.hardAspect;
      scanTransitsToPoint({
        planets: activeTriggers,
        targetDeg: apexPos.longitude,
        aspectDeg: 0,
        maxOrb: orbLim,
        onHit: (planet, win, trigLon, isRx) => {
          const pName = BODY_META[planet].name;
          const apexName = BODY_META[pat.apex!].name;
          const patLabel =
            pat.kind === 'boomerang'
              ? 'Boomerang'
              : pat.kind === 'yod'
                ? 'Yod'
                : pat.kind === 't_square'
                  ? 'T-Square'
                  : pat.kind === 'grand_cross'
                    ? 'Grand Cross'
                    : 'Grand Trine';
          const ctx = describeBodyContext(natal, pat.apex!);
          const legDetails = pat.members.map((m) => {
            const p = natal.bodies[m];
            return `Natal ${BODY_META[m].name} ${formatDegree(p.longitude)}`;
          });
          pendingPins.push({
            id: makePinId([bandId, 'apex', planet, Math.round(win.exactMs / DAY_MS)]),
            bandId,
            groupKey: `${bandId}::apex::${planet}`,
            category: 'apex_activation',
            patternKind: pat.kind,
            headline: `Transiting ${pName} activates natal ${patLabel} apex (${apexName})`,
            shortLabel: `${BODY_META[planet].glyph} ☌ ${BODY_META[pat.apex!].abbr} Apex`,
            triggerBody: planet,
            targetBody: pat.apex,
            aspectDeg: 0,
            aspectName: 'Conjunction',
            triggerDegree: trigLon,
            targetDegree: apexPos.longitude,
            releaseDegree: pat.releaseDegree,
            startUtc: new Date(win.startMs),
            exactUtc: new Date(win.exactMs),
            endUtc: new Date(win.endMs),
            tightestOrb: win.tightestOrb,
            isRetrograde: isRx,
            weight: Math.min(10, planetTriggerWeight(planet) + 1),
            uncertain: pat.uncertain,
            houseContext: ctx,
            involvedBodies: Array.from(new Set<BodyId>([...pat.members, planet])),
            isFastMoonOnly: planet === 'moon',
            legDetails: [
              `Trigger orb to apex: ${formatOrb(win.tightestOrb)}`,
              ...legDetails,
            ],
          });
        },
      });
    }

    // Release Point / Empty Leg activation (0° on opposite point!)
    if (pat.releaseDegree !== undefined) {
      const orbLim = pat.kind === 't_square' ? orbs.hardAspect : orbs.quincunx;
      scanTransitsToPoint({
        planets: activeTriggers,
        targetDeg: pat.releaseDegree,
        aspectDeg: 0,
        maxOrb: orbLim,
        onHit: (planet, win, trigLon, isRx) => {
          const pName = BODY_META[planet].name;
          const isTSq = pat.kind === 't_square';
          const effectivePattern: PatternKind = isTSq ? 'grand_cross' : 'boomerang';
          const headline = isTSq
            ? `Transiting ${pName} hits T-Square empty leg (Dynamic Grand Cross)`
            : `Transiting ${pName} hits Yod release point (Boomerang activation)`;
          const shortLabel = isTSq
            ? `${BODY_META[planet].glyph} Empty Leg`
            : `${BODY_META[planet].glyph} Boomerang`;
          const relHouse =
            natal.chart.certainty === 'unknown'
              ? ''
              : `${ordinalHouse(
                  ((Math.floor(pat.releaseDegree! / 30) - natal.ascSignIndex + 12) % 12) + 1
                )} house release`;
          pendingPins.push({
            id: makePinId([bandId, 'release', planet, Math.round(win.exactMs / DAY_MS)]),
            bandId,
            groupKey: `${bandId}::release::${planet}`,
            category: 'release_activation',
            patternKind: effectivePattern,
            headline,
            shortLabel,
            triggerBody: planet,
            targetBody: pat.apex,
            aspectDeg: 180,
            aspectName: 'Opposition to Apex',
            triggerDegree: trigLon,
            targetDegree: pat.releaseDegree!,
            releaseDegree: pat.releaseDegree,
            startUtc: new Date(win.startMs),
            exactUtc: new Date(win.exactMs),
            endUtc: new Date(win.endMs),
            tightestOrb: win.tightestOrb,
            isRetrograde: isRx,
            weight: Math.min(10, planetTriggerWeight(planet) + 2),
            uncertain: pat.uncertain,
            houseContext: [relHouse, pat.apex ? describeBodyContext(natal, pat.apex) : '']
              .filter(Boolean)
              .join(' · '),
            involvedBodies: Array.from(new Set<BodyId>([...pat.members, planet])),
            isFastMoonOnly: planet === 'moon',
            legDetails: [
              `Release point: ${formatDegree(pat.releaseDegree!)} (orb ${formatOrb(win.tightestOrb)})`,
              ...(pat.base
                ? [
                    `Base: ${BODY_META[pat.base[0]].name} (${formatDegree(natal.bodies[pat.base[0]].longitude)}) & ${BODY_META[pat.base[1]].name} (${formatDegree(natal.bodies[pat.base[1]].longitude)})`,
                  ]
                : []),
            ],
          });
        },
      });
    }

    // Grand Cross corner hits (0° to any of the 4 members by Mars/Sun/Outer planets)
    if (pat.kind === 'grand_cross') {
      const gcTriggers = activeTriggers.filter((p) => p !== 'mercury' && p !== 'venus');
      for (const member of pat.members) {
        const mPos = natal.bodies[member];
        scanTransitsToPoint({
          planets: gcTriggers,
          targetDeg: mPos.longitude,
          aspectDeg: 0,
          maxOrb: orbs.hardAspect,
          onHit: (planet, win, trigLon, isRx) => {
            pendingPins.push({
              id: makePinId([bandId, 'gc', member, planet, Math.round(win.exactMs / DAY_MS)]),
              bandId,
              groupKey: `${bandId}::gc::${member}::${planet}`,
              category: 'apex_activation',
              patternKind: 'grand_cross',
              headline: `Transiting ${BODY_META[planet].name} triggers Grand Cross at ${BODY_META[member].name}`,
              shortLabel: `${BODY_META[planet].glyph} ☌ ${BODY_META[member].abbr} (GC)`,
              triggerBody: planet,
              targetBody: member,
              aspectDeg: 0,
              aspectName: 'Conjunction',
              triggerDegree: trigLon,
              targetDegree: mPos.longitude,
              startUtc: new Date(win.startMs),
              exactUtc: new Date(win.exactMs),
              endUtc: new Date(win.endMs),
              tightestOrb: win.tightestOrb,
              isRetrograde: isRx,
              weight: Math.min(10, planetTriggerWeight(planet) + 1),
              uncertain: pat.uncertain,
              houseContext: describeBodyContext(natal, member),
              involvedBodies: Array.from(new Set<BodyId>([...pat.members, planet])),
              isFastMoonOnly: planet === 'moon',
              legDetails: [`Trigger orb to ${BODY_META[member].name}: ${formatOrb(win.tightestOrb)}`],
            });
          },
        });
      }
    }

    if (pendingPins.length > 0) {
      ensureBand({
        id: bandId,
        kind: 'natal_pattern',
        title: pat.label,
        subtitle: releaseStr,
        patternKind: pat.kind,
        startUtc: rangeStart,
        endUtc: rangeEnd,
        sensitiveDegree: pat.apex ? natal.bodies[pat.apex].longitude : undefined,
        releaseDegree: pat.releaseDegree,
        involvedBodies: pat.members,
        weight: pat.kind === 'grand_trine' ? 5 : 9,
        uncertain: pat.uncertain,
      });
      allPinsWithPadding.push(...pendingPins);
    }
  }

  // =========================================================================
  // B. DYNAMIC PATTERN COMPLETIONS (2-Body Natal Anchors + Transiting 3rd Leg)
  //    Enforces composite multi-leg orb validation (no ghost Yods!)
  // =========================================================================
  const anchors = detectNatalTwoBodyAnchors(natal, orbs, includeGrandTrine);
  const existingPatternKeys = new Set(natalPatterns.map((p) => p.members.slice().sort().join('_')));

  for (const anchor of anchors) {
    const lonA = natal.bodies[anchor.bodyA].longitude;
    const lonB = natal.bodies[anchor.bodyB].longitude;
    const bandId = `band-dyn-${anchor.id}`;
    const pendingPins: (TriggerPin & { groupKey: string })[] = [];

    for (const comp of anchor.completionDegrees) {
      const isYod = comp.patternKind === 'yod';
      const isGT = comp.patternKind === 'grand_trine';
      const maxOrb = isYod ? orbs.quincunx : isGT ? orbs.grandTrine : orbs.hardAspect;

      // Custom composite orb evaluator: guarantees BOTH legs are inside tight orb simultaneously
      // AND scopes to this specific completion degree so opposite apexes never emit duplicates!
      const evalCompositeOrbFromLon = (lon: number): number => {
        if (aspectOrb(lon, comp.degree, 0) > maxOrb + 4) {
          return 99;
        }
        if (isYod) {
          return Math.max(aspectOrb(lon, lonA, 150), aspectOrb(lon, lonB, 150));
        }
        if (isGT) {
          return Math.max(aspectOrb(lon, lonA, 120), aspectOrb(lon, lonB, 120));
        }
        if (anchor.kind === 'opposition_tsq_base') {
          return Math.max(aspectOrb(lon, lonA, 90), aspectOrb(lon, lonB, 90));
        }
        // square_tsq_base: opposes one leg and squares the other
        const orbOppA = Math.max(aspectOrb(lon, lonA, 180), aspectOrb(lon, lonB, 90));
        const orbOppB = Math.max(aspectOrb(lon, lonB, 180), aspectOrb(lon, lonA, 90));
        return Math.min(orbOppA, orbOppB);
      };

      // Use Sun, Mars, Outer planets (and Venus/Mercury only for Yod completions or tight patterns)
      const dynPlanets: PlanetId[] = isYod
        ? activeTriggers
        : activeTriggers.filter((p) => p !== 'mercury' || orbs.hardAspect <= 1.25);

      scanTransitsToPoint({
        planets: dynPlanets,
        targetDeg: comp.degree,
        aspectDeg: 0,
        maxOrb,
        customOrbFromLon: evalCompositeOrbFromLon,
        onHit: (planet, win, trigLon, isRx) => {
          // Skip if this exact planet is already natal at that degree (handled as natal pattern)
          if (existingPatternKeys.has([anchor.bodyA, anchor.bodyB, planet].sort().join('_'))) {
            return;
          }

          const leg1 = isYod
            ? aspectOrb(trigLon, lonA, 150)
            : isGT
              ? aspectOrb(trigLon, lonA, 120)
              : anchor.kind === 'opposition_tsq_base'
                ? aspectOrb(trigLon, lonA, 90)
                : Math.min(aspectOrb(trigLon, lonA, 180), aspectOrb(trigLon, lonA, 90));
          const leg2 = isYod
            ? aspectOrb(trigLon, lonB, 150)
            : isGT
              ? aspectOrb(trigLon, lonB, 120)
              : anchor.kind === 'opposition_tsq_base'
                ? aspectOrb(trigLon, lonB, 90)
                : Math.min(aspectOrb(trigLon, lonB, 180), aspectOrb(trigLon, lonB, 90));

          const compositeAvg = (leg1 + leg2) / 2;
          const releaseDeg = isYod || comp.patternKind === 't_square'
            ? normalizeDeg(trigLon + 180)
            : undefined;

          // Check if a natal planet already sits on the opposite release point -> Dynamic Boomerang!
          let effectiveKind: PatternKind = comp.patternKind;
          let boomerangPartner: BodyId | undefined;
          if (isYod && releaseDeg !== undefined) {
            for (const cand of getActiveNatalBodies(natal)) {
              if (cand === anchor.bodyA || cand === anchor.bodyB) continue;
              if (aspectOrb(natal.bodies[cand].longitude, releaseDeg, 0) <= orbs.quincunx + 0.5) {
                effectiveKind = 'boomerang';
                boomerangPartner = cand;
                break;
              }
            }
          }

          const patTitle =
            effectiveKind === 'boomerang'
              ? 'Dynamic Boomerang'
              : effectiveKind === 'yod'
                ? 'Dynamic Yod'
                : effectiveKind === 't_square'
                  ? 'Dynamic T-Square'
                  : 'Dynamic Grand Trine';

          const aAbbr = BODY_META[anchor.bodyA].abbr;
          const bAbbr = BODY_META[anchor.bodyB].abbr;
          const pName = BODY_META[planet].name;

          const baseWeight = planetTriggerWeight(planet) + (isYod ? 1 : isGT ? -2 : 0);
          const lumBoost =
            BODY_META[anchor.bodyA].isLuminary ||
            BODY_META[anchor.bodyA].isAngle ||
            BODY_META[anchor.bodyB].isLuminary ||
            BODY_META[anchor.bodyB].isAngle
              ? 1
              : 0;

          pendingPins.push({
            id: makePinId([bandId, comp.patternKind, Math.round(comp.degree), planet, Math.round(win.exactMs / DAY_MS)]),
            bandId,
            groupKey: `${bandId}::${Math.round(comp.degree)}::${planet}`,
            category: 'pattern_completion',
            patternKind: effectiveKind,
            headline: `Transiting ${pName} completes ${patTitle} with natal ${BODY_META[anchor.bodyA].name}–${BODY_META[anchor.bodyB].name}`,
            shortLabel: `${BODY_META[planet].glyph} ${effectiveKind === 'boomerang' ? 'Boomerang' : effectiveKind === 'yod' ? 'Yod' : effectiveKind === 't_square' ? 'T-Sq' : 'G-Trine'}`,
            triggerBody: planet,
            targetBody: anchor.bodyA,
            aspectDeg: isYod ? 150 : isGT ? 120 : 90,
            aspectName: isYod ? 'Quincunx Apex' : isGT ? 'Trine 3rd Leg' : 'Hard Apex',
            triggerDegree: trigLon,
            targetDegree: comp.degree,
            releaseDegree: releaseDeg,
            startUtc: new Date(win.startMs),
            exactUtc: new Date(win.exactMs),
            endUtc: new Date(win.endMs),
            tightestOrb: win.tightestOrb,
            compositeOrb: compositeAvg,
            isRetrograde: isRx,
            weight: Math.max(1, Math.min(10, baseWeight + lumBoost)),
            uncertain: anchor.uncertain,
            houseContext: [
              describeBodyContext(natal, anchor.bodyA),
              describeBodyContext(natal, anchor.bodyB),
            ]
              .filter(Boolean)
              .slice(0, 2)
              .join(' | '),
            involvedBodies: Array.from(
              new Set<BodyId>([
                anchor.bodyA,
                anchor.bodyB,
                planet,
                ...(boomerangPartner ? [boomerangPartner] : []),
              ])
            ),
            isFastMoonOnly: planet === 'moon',
            legDetails: [
              `Base ${aAbbr}–${bAbbr} natal orb: ${formatOrb(anchor.baseOrb)}`,
              `Leg 1 (${pName} → ${aAbbr}): ${formatOrb(leg1)}`,
              `Leg 2 (${pName} → ${bAbbr}): ${formatOrb(leg2)}`,
              ...(boomerangPartner
                ? [`Boomerang release occupied by natal ${BODY_META[boomerangPartner].name}`]
                : releaseDeg !== undefined
                  ? [`Release point: ${formatDegree(releaseDeg)}`]
                  : []),
            ],
          });
        },
      });
    }

    if (pendingPins.length > 0) {
      const aAbbr = BODY_META[anchor.bodyA].abbr;
      const bAbbr = BODY_META[anchor.bodyB].abbr;
      const bandTitle =
        anchor.kind === 'sextile_yod_base'
          ? `Natal Sextile Base · ${aAbbr}⚹${bAbbr}`
          : anchor.kind === 'opposition_tsq_base'
            ? `Natal Opposition Base · ${aAbbr}☍${bAbbr}`
            : anchor.kind === 'square_tsq_base'
              ? `Natal Square Base · ${aAbbr}□${bAbbr}`
              : `Natal Trine Base · ${aAbbr}△${bAbbr}`;

      ensureBand({
        id: bandId,
        kind: 'transit_setup',
        title: bandTitle,
        subtitle: `Base orb ${formatOrb(anchor.baseOrb)} · Target ${formatDegree(anchor.completionDegrees[0].degree)}`,
        patternKind: anchor.completionDegrees[0].patternKind,
        startUtc: rangeStart,
        endUtc: rangeEnd,
        sensitiveDegree: anchor.completionDegrees[0].degree,
        releaseDegree: normalizeDeg(anchor.completionDegrees[0].degree + 180),
        involvedBodies: [anchor.bodyA, anchor.bodyB],
        weight: anchor.kind === 'trine_gt_base' ? 4 : 7,
        uncertain: anchor.uncertain,
      });
      allPinsWithPadding.push(...pendingPins);
    }
  }

  // =========================================================================
  // C. ECLIPSES + ECLIPSE-AS-SETUP LATENT ECHO BANDS (6–9 months)
  // =========================================================================
  const eclipseScanStart = new Date(rangeStart.getTime() - 270 * DAY_MS);
  const allScannedEclipses = includeEclipses
    ? getCachedEclipses(year, eclipseScanStart, rangeEnd, settings)
    : [];
  const eclipsesInRange = allScannedEclipses.filter(
    (e) => e.peakUtc >= rangeStart && e.peakUtc <= rangeEnd
  );

  if (includeEclipses) {
    const natalTargets = sensitivePoints.filter(
      (sp) => sp.kind === 'natal_planet' || sp.kind === 'angle'
    );

    for (const ec of allScannedEclipses) {
      // Check if this eclipse hits any natal planet or angle (0°, 180°, or 90° nodal bending!)
      const hits: { sp: SensitivePoint; aspectDeg: number; orb: number }[] = [];
      for (const sp of natalTargets) {
        for (const asp of [0, 180, 90]) {
          const orb = aspectOrb(ec.degree, sp.degree, asp);
          const limit = asp === 90 ? orbs.eclipse * 0.85 : orbs.eclipse;
          if (orb <= limit) {
            hits.push({ sp, aspectDeg: asp, orb });
          }
        }
      }
      if (hits.length === 0) continue;

      hits.sort((a, b) => a.orb - b.orb);
      const primaryHit = hits[0];
      const echoStartMs = ec.peakUtc.getTime();
      const echoEndMs = echoStartMs + 240 * DAY_MS; // ~8-month latent eclipse band

      // Skip if the entire echo band expired before the viewed year
      if (echoEndMs < rangeStart.getTime()) continue;

      const bandId = `band-eclipse-${ec.id}`;
      const hitSummary = hits
        .slice(0, 2)
        .map((h) => `${ASPECT_NAMES[h.aspectDeg].glyph} ${h.sp.bodyId ? BODY_META[h.sp.bodyId].abbr : h.sp.label}`)
        .join(', ');

      // Register eclipse degree as a SensitivePoint!
      sensitivePoints.push({
        id: `sp-eclipse-${ec.id}`,
        label: `${eclipseShortBadge(ec.kind)} degree (${formatDegree(ec.degree)})`,
        degree: ec.degree,
        aspectSet: [0, 180],
        orb: orbs.eclipseEcho,
        sourceSetupId: bandId,
        kind: 'eclipse_echo',
        weight: ec.kind === 'solar_total' || ec.kind === 'lunar_total' ? 10 : 8,
        uncertain: primaryHit.sp.uncertain,
      });

      const isMajorEclipse =
        ec.kind === 'solar_total' || ec.kind === 'solar_annular' || ec.kind === 'lunar_total';

      ensureBand({
        id: bandId,
        kind: 'eclipse_echo',
        title: `${eclipseShortBadge(ec.kind)} · ${formatDegree(ec.degree)}`,
        subtitle: `Hits ${hitSummary} · Latent echo band (8 mo)`,
        eclipseKind: ec.kind,
        startUtc: new Date(Math.max(echoStartMs, rangeStart.getTime())),
        endUtc: new Date(Math.min(echoEndMs, rangeEnd.getTime())),
        sensitiveDegree: ec.degree,
        releaseDegree: normalizeDeg(ec.degree + 180),
        involvedBodies: hits.map((h) => h.sp.bodyId).filter(Boolean) as BodyId[],
        weight: isMajorEclipse ? 10 : 8,
        uncertain: hits.every((h) => h.sp.uncertain),
      });

      // Pin 1: The Eclipse Hit itself (if inside range)
      if (ec.peakUtc >= rangeStart && ec.peakUtc <= rangeEnd) {
        const aspectLabel =
          primaryHit.aspectDeg === 90
            ? 'Square (Nodal Bending)'
            : ASPECT_NAMES[primaryHit.aspectDeg].name;
        const targetBody = primaryHit.sp.bodyId;
        allPinsWithPadding.push({
          id: makePinId([bandId, 'hit']),
          bandId,
          groupKey: `${bandId}::hit`,
          category: 'eclipse_hit',
          eclipseKind: ec.kind,
          headline: `${eclipseKindLabel(ec.kind)} ${aspectLabel.toLowerCase()} natal ${
            targetBody ? BODY_META[targetBody].name : primaryHit.sp.label
          }`,
          shortLabel: `${eclipseShortBadge(ec.kind)} ${ASPECT_NAMES[primaryHit.aspectDeg].glyph} ${
            targetBody ? BODY_META[targetBody].abbr : ''
          }`,
          triggerBody: 'eclipse',
          targetBody,
          aspectDeg: primaryHit.aspectDeg,
          aspectName: aspectLabel,
          triggerDegree: ec.degree,
          targetDegree: primaryHit.sp.degree,
          releaseDegree: normalizeDeg(ec.degree + 180),
          startUtc: new Date(ec.peakUtc.getTime() - 2 * DAY_MS),
          exactUtc: ec.peakUtc,
          endUtc: new Date(ec.peakUtc.getTime() + 2 * DAY_MS),
          tightestOrb: primaryHit.orb,
          isRetrograde: false,
          weight: isMajorEclipse ? 10 : 8,
          uncertain: primaryHit.sp.uncertain,
          houseContext: targetBody ? describeBodyContext(natal, targetBody) : '',
          involvedBodies: hits.map((h) => h.sp.bodyId).filter(Boolean) as BodyId[],
          isFastMoonOnly: false,
          legDetails: [
            `Eclipse degree: ${formatDegree(ec.degree)} · North Node: ${formatDegree(ec.northNodeDegree)}`,
            ...hits.map(
              (h) =>
                `${ASPECT_NAMES[h.aspectDeg].name} natal ${
                  h.sp.bodyId ? BODY_META[h.sp.bodyId].name : h.sp.label
                } (orb ${formatOrb(h.orb)})`
            ),
          ],
        });
      }

      // Pin 2: Later Mars / Sun triggers crossing the exact latent eclipse degree!
      const echoTriggers: PlanetId[] = ['mars', 'sun'];
      for (const asp of [0, 180]) {
        scanTransitsToPoint({
          planets: echoTriggers,
          targetDeg: ec.degree,
          aspectDeg: asp,
          maxOrb: orbs.eclipseEcho,
          windowStartMs: echoStartMs + 5 * DAY_MS, // Skip the eclipse day itself for Sun
          windowEndMs: echoEndMs,
          onHit: (planet, win, trigLon, isRx) => {
            const pName = BODY_META[planet].name;
            const ecDateStr = ec.peakUtc.toISOString().slice(0, 10);
            const natalTargetList = hits
              .slice(0, 2)
              .map(
                (h) =>
                  `${ASPECT_NAMES[h.aspectDeg].glyph} Natal ${
                    h.sp.bodyId ? BODY_META[h.sp.bodyId].name : h.sp.label
                  }`
              )
              .join(', ');
            const shortNatal = primaryHit.sp.bodyId
              ? `${ASPECT_NAMES[primaryHit.aspectDeg].glyph} ${BODY_META[primaryHit.sp.bodyId].abbr}`
              : 'Eclipse°';
            allPinsWithPadding.push({
              id: makePinId([bandId, 'echo', planet, asp, Math.round(win.exactMs / DAY_MS)]),
              bandId,
              groupKey: `${bandId}::echo::${planet}::${asp}`,
              category: 'eclipse_echo_trigger',
              eclipseKind: ec.kind,
              headline: `Transiting ${pName} ${ASPECT_NAMES[asp].name.toLowerCase()} ${ecDateStr} ${eclipseShortBadge(ec.kind)} degree (${formatDegree(ec.degree)}) · activates ${natalTargetList}`,
              shortLabel: `${BODY_META[planet].glyph} ${ASPECT_NAMES[asp].glyph} Ec° (${shortNatal})`,
              triggerBody: planet,
              targetBody: primaryHit.sp.bodyId,
              aspectDeg: asp,
              aspectName: ASPECT_NAMES[asp].name,
              triggerDegree: trigLon,
              targetDegree: ec.degree,
              startUtc: new Date(win.startMs),
              exactUtc: new Date(win.exactMs),
              endUtc: new Date(win.endMs),
              tightestOrb: win.tightestOrb,
              isRetrograde: isRx,
              weight: planet === 'mars' ? 9 : 7,
              uncertain: primaryHit.sp.uncertain,
              houseContext: primaryHit.sp.bodyId
                ? `Natal ${BODY_META[primaryHit.sp.bodyId].name} · ${describeBodyContext(natal, primaryHit.sp.bodyId)}`
                : '',
              involvedBodies: Array.from(
                new Set<BodyId>([
                  ...(hits.map((h) => h.sp.bodyId).filter(Boolean) as BodyId[]),
                  planet,
                ])
              ),
              isFastMoonOnly: false,
              legDetails: [
                `Prior eclipse: ${ecDateStr} ${eclipseShortBadge(ec.kind)} at ${formatDegree(ec.degree)}`,
                ...hits.map(
                  (h) =>
                    `Natal hit: Eclipse ${ASPECT_NAMES[h.aspectDeg].name.toLowerCase()} Natal ${
                      h.sp.bodyId ? BODY_META[h.sp.bodyId].name : h.sp.label
                    } (${formatDegree(h.sp.degree)}, orb ${formatOrb(h.orb)})`
                ),
                `Echo trigger: ${pName} ${ASPECT_NAMES[asp].name.toLowerCase()} to eclipse degree (orb ${formatOrb(win.tightestOrb)})`,
              ],
            });
          },
        });
      }
    }
  }

  // =========================================================================
  // D. OUTER-PLANET STATIONS (Rx / Direct) DIRECTLY ON SENSITIVE DEGREES
  // =========================================================================
  if (includeStations) {
    for (const planet of OUTER_PLANETS) {
      const arr = grid.lons[planet];
      // Detect zero-crossings in daily motion (speed sign change)
      for (let i = 1; i < dayCount - 1; i++) {
        const dPrev = ((arr[i] - arr[i - 1] + 540) % 360) - 180;
        const dNext = ((arr[i + 1] - arr[i] + 540) % 360) - 180;
        if ((dPrev >= 0 && dNext < 0) || (dPrev <= 0 && dNext > 0)) {
          const isStationRx = dPrev >= 0 && dNext < 0;
          // Bisect exact station time where speed === 0
          let lo = paddedStartMs + (i - 1) * DAY_MS;
          let hi = paddedStartMs + (i + 1) * DAY_MS;
          for (let iter = 0; iter < 12; iter++) {
            const mid = (lo + hi) / 2;
            const sp = getPlanetSpeed(planet, new Date(mid), settings);
            if ((isStationRx && sp > 0) || (!isStationRx && sp < 0)) lo = mid;
            else hi = mid;
          }
          const exactMs = (lo + hi) / 2;
          if (exactMs < rangeStart.getTime() || exactMs > rangeEnd.getTime()) continue;

          const stationLon = getPlanetLongitude(planet, new Date(exactMs), settings);
          // Check against all sensitive points
          const stHits: { sp: SensitivePoint; asp: number; orb: number }[] = [];
          for (const sp of sensitivePoints) {
            for (const asp of [0, 90, 180, 150]) {
              const orb = aspectOrb(stationLon, sp.degree, asp);
              const lim = asp === 150 ? Math.min(orbs.station, orbs.quincunx) : orbs.station;
              if (orb <= lim) {
                stHits.push({ sp, asp, orb });
              }
            }
          }
          if (stHits.length === 0) continue;

          stHits.sort((a, b) => a.orb - b.orb);
          const best = stHits[0];
          const pName = BODY_META[planet].name;
          const stType = isStationRx ? 'Stations Retrograde' : 'Stations Direct';
          const bandId = `band-station-${planet}-${Math.round(exactMs / DAY_MS)}`;

          // Station locks the degree for ~14–28 days around exact station
          const plateauDays = planet === 'jupiter' ? 12 : planet === 'saturn' ? 18 : 26;
          const startUtc = new Date(Math.max(rangeStart.getTime(), exactMs - plateauDays * DAY_MS));
          const endUtc = new Date(Math.min(rangeEnd.getTime(), exactMs + plateauDays * DAY_MS));

          ensureBand({
            id: bandId,
            kind: 'station_arc',
            title: `${pName} ${isStationRx ? 'Rx' : 'Direct'} Station · ${formatDegree(stationLon)}`,
            subtitle: `${ASPECT_NAMES[best.asp].name} ${best.sp.label} · ${plateauDays * 2}d stationary lock`,
            startUtc,
            endUtc,
            sensitiveDegree: stationLon,
            involvedBodies: Array.from(
              new Set<BodyId>([
                planet,
                ...(stHits.map((h) => h.sp.bodyId).filter(Boolean) as BodyId[]),
              ])
            ),
            weight: 10,
            uncertain: stHits.every((h) => h.sp.uncertain),
          });

          allPinsWithPadding.push({
            id: makePinId([bandId, 'station']),
            bandId,
            groupKey: `${bandId}::station`,
            category: 'outer_station',
            headline: `${pName} ${stType} ${ASPECT_NAMES[best.asp].name.toLowerCase()} ${best.sp.label}`,
            shortLabel: `${BODY_META[planet].glyph} ${isStationRx ? 'SRx' : 'SD'} ${ASPECT_NAMES[best.asp].glyph} ${
              best.sp.bodyId ? BODY_META[best.sp.bodyId].abbr : 'Pt'
            }`,
            triggerBody: planet,
            targetBody: best.sp.bodyId,
            aspectDeg: best.asp,
            aspectName: ASPECT_NAMES[best.asp].name,
            triggerDegree: stationLon,
            targetDegree: best.sp.degree,
            startUtc,
            exactUtc: new Date(exactMs),
            endUtc,
            tightestOrb: best.orb,
            isRetrograde: isStationRx,
            isStation: isStationRx ? 'rx' : 'direct',
            weight: 10,
            uncertain: best.sp.uncertain,
            houseContext: best.sp.bodyId ? describeBodyContext(natal, best.sp.bodyId) : '',
            involvedBodies: Array.from(
              new Set<BodyId>([
                planet,
                ...(stHits.map((h) => h.sp.bodyId).filter(Boolean) as BodyId[]),
              ])
            ),
            isFastMoonOnly: false,
            legDetails: [
              `Station longitude: ${formatDegree(stationLon)} (${isStationRx ? 'Turning Retrograde' : 'Turning Direct'})`,
              ...stHits.slice(0, 3).map(
                (h) => `${ASPECT_NAMES[h.asp].name} ${h.sp.label} (orb ${formatOrb(h.orb)})`
              ),
            ],
          });
        }
      }
    }
  }

  // =========================================================================
  // E. OPTIONAL SECONDARY PROGRESSIONS (Rendered strictly as slow Layer 1 Bands)
  // =========================================================================
  if (includeProgressions) {
    const midYear = new Date(Date.UTC(year, 5, 15, 12, 0, 0));
    const progMid = computeProgressedPositions(natal, midYear);
    const progBodies: ('sun' | 'moon' | 'mercury' | 'venus' | 'mars')[] = ['sun', 'moon', 'venus', 'mars'];
    const natalTargets = getActiveNatalBodies(natal);

    for (const pBody of progBodies) {
      const pLon = progMid[pBody];
      for (const nBody of natalTargets) {
        const nLon = natal.bodies[nBody].longitude;
        for (const asp of [0, 90, 180, 150]) {
          const orb = aspectOrb(pLon, nLon, asp);
          if (orb <= 1.0) {
            const bandId = `band-prog-${pBody}-${asp}-${nBody}`;
            const pUncertain =
              (pBody === 'moon' && natal.chart.certainty === 'unknown') ||
              (BODY_META[nBody].isAngle &&
                (natal.chart.certainty === 'approx' || natal.chart.certainty === 'unknown'));

            ensureBand({
              id: bandId,
              kind: 'progressed_setup',
              title: `Progressed ${BODY_META[pBody].name} ${ASPECT_NAMES[asp].glyph} Natal ${BODY_META[nBody].name}`,
              subtitle: `Secondary Progression · Mid-year orb ${formatOrb(orb)} · ${formatDegree(pLon)}`,
              startUtc: rangeStart,
              endUtc: rangeEnd,
              sensitiveDegree: pLon,
              involvedBodies: [pBody, nBody],
              weight: pBody === 'sun' || pBody === 'moon' ? 9 : 7,
              uncertain: pUncertain,
            });

            // Scan Sun & Mars triggers crossing the exact progressed degree during the year
            scanTransitsToPoint({
              planets: ['sun', 'mars'],
              targetDeg: pLon,
              aspectDeg: 0,
              maxOrb: Math.min(orbs.hardAspect, 1.5),
              windowStartMs: rangeStart.getTime(),
              windowEndMs: rangeEnd.getTime(),
              onHit: (planet, win, trigLon, isRx) => {
                allPinsWithPadding.push({
                  id: makePinId([bandId, 'trig', planet, Math.round(win.exactMs / DAY_MS)]),
                  bandId,
                  groupKey: `${bandId}::trig::${planet}`,
                  category: 'apex_activation',
                  headline: `Transiting ${BODY_META[planet].name} triggers Progressed ${BODY_META[pBody].name} ${ASPECT_NAMES[asp].glyph} Natal ${BODY_META[nBody].name}`,
                  shortLabel: `${BODY_META[planet].glyph} → Prog ${BODY_META[pBody].abbr}`,
                  triggerBody: planet,
                  targetBody: nBody,
                  aspectDeg: 0,
                  aspectName: 'Conjunction to Progressed Point',
                  triggerDegree: trigLon,
                  targetDegree: pLon,
                  startUtc: new Date(win.startMs),
                  exactUtc: new Date(win.exactMs),
                  endUtc: new Date(win.endMs),
                  tightestOrb: win.tightestOrb,
                  isRetrograde: isRx,
                  weight: planet === 'mars' ? 8 : 7,
                  uncertain: pUncertain,
                  houseContext: describeBodyContext(natal, nBody),
                  involvedBodies: Array.from(new Set<BodyId>([pBody, nBody, planet])),
                  isFastMoonOnly: false,
                  legDetails: [
                    `Progressed ${BODY_META[pBody].name}: ${formatDegree(pLon)} (${ASPECT_NAMES[asp].name} natal ${BODY_META[nBody].abbr}, orb ${formatOrb(orb)})`,
                    `Transiting ${BODY_META[planet].name} trigger orb: ${formatOrb(win.tightestOrb)}`,
                  ],
                });
              },
            });
          }
        }
      }
    }
  }

  // =========================================================================
  // E2. TRANSIT-TO-TRANSIT CONJUNCTIONS LANDING ON NATAL POINTS
  //     (e.g. Mars ☌ Uranus conjunct ASC, Saturn ☌ Neptune square Sun/Nodes)
  // =========================================================================
  if (includeTransitConjunctions) {
    const activeNatal: BodyId[] = [
      ...getActiveNatalBodies(natal),
      'northNode',
      ...(includeChiron ? (['chiron'] as BodyId[]) : []),
    ];
    const natalHitOrb = Math.min(orbs.hardAspect, 2.0);

    for (const [p1, p2] of SKY_CONJUNCTION_PAIRS) {
      const arr1 = grid.lons[p1];
      const arr2 = grid.lons[p2];
      if (!arr1 || !arr2) continue;

      const pairOrbs: number[] = new Array(dayCount);
      for (let i = 0; i < dayCount; i++) {
        pairOrbs[i] = aspectOrb(arr1[i], arr2[i], 0);
      }

      const conjOrbLimit = 2.0;
      const conjWins = extractRefinedWindows(
        paddedStartMs,
        DAY_MS,
        pairOrbs,
        conjOrbLimit,
        (ms) => {
          const dt = new Date(ms);
          return aspectOrb(
            getPlanetLongitude(p1, dt, settings),
            getPlanetLongitude(p2, dt, settings),
            0
          );
        }
      );

      for (const win of conjWins) {
        if (win.endMs < rangeStart.getTime() || win.startMs > rangeEnd.getTime()) continue;
        const exactDate = new Date(win.exactMs);
        const lon1 = getPlanetLongitude(p1, exactDate, settings);
        const lon2 = getPlanetLongitude(p2, exactDate, settings);
        const conjLon = shortMidpoint(lon1, lon2);

        // Check if this sky conjunction lands in tight hard aspect (0°, 90°, 180°) to any active natal body
        const natalHits: { body: BodyId; asp: number; orb: number }[] = [];
        for (const nBody of activeNatal) {
          const nLon = natal.bodies[nBody].longitude;
          for (const asp of [0, 90, 180]) {
            const o = aspectOrb(conjLon, nLon, asp);
            if (o <= natalHitOrb) {
              natalHits.push({ body: nBody, asp, orb: o });
            }
          }
        }
        if (natalHits.length === 0) continue;

        natalHits.sort((a, b) => a.orb - b.orb);
        const primary = natalHits[0];

        // Scan co-occurring transiting sky aspects to this exact conjunction degree (e.g. trine Pluto, square Nodes)
        const coSkyBodies: PlanetId[] = (
          [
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
            'northNode',
            ...(includeChiron ? (['chiron'] as PlanetId[]) : []),
          ] as PlanetId[]
        ).filter((b) => b !== p1 && b !== p2);

        const coSkyHits: { body: PlanetId; asp: number; orb: number }[] = [];
        for (const sb of coSkyBodies) {
          const sLon = getPlanetLongitude(sb, exactDate, settings);
          const maxCoOrb = sb === 'moon' || sb === 'northNode' ? 3.0 : 2.5;
          for (const asp of [0, 60, 90, 120, 180]) {
            const o = aspectOrb(conjLon, sLon, asp);
            if (o <= maxCoOrb) {
              coSkyHits.push({ body: sb, asp, orb: o });
              break;
            }
          }
        }
        coSkyHits.sort((a, b) => a.orb - b.orb);

        const isUncertain =
          (natal.chart.certainty === 'approx' || natal.chart.certainty === 'unknown') &&
          natalHits.every((h) => BODY_META[h.body].isAngle);

        const p1Meta = BODY_META[p1];
        const p2Meta = BODY_META[p2];
        const targetMeta = BODY_META[primary.body];
        const targetDisplay = primary.body === 'northNode' ? 'Nodal Axis' : targetMeta.name;
        const hitSummary = natalHits
          .slice(0, 2)
          .map((h) => `${ASPECT_NAMES[h.asp].glyph} Natal ${BODY_META[h.body].abbr}`)
          .join(', ');

        const startUtc = new Date(Math.max(rangeStart.getTime(), win.startMs));
        const endUtc = new Date(Math.min(rangeEnd.getTime(), win.endMs));
        const baseBandPrefix = `band-tconj-${p1}_${p2}-${primary.body}-${primary.asp}`;

        // Only merge onto an existing band if within 120 days (true retrograde loop).
        // Separate synodic cycles (e.g. Jan & Dec Venus ☌ Pluto ~10 months apart) stay separate crisp bands!
        const nearbyBand = bands.find(
          (b) =>
            b.id.startsWith(`${baseBandPrefix}-`) &&
            Math.abs(startUtc.getTime() - b.endUtc.getTime()) <= 120 * DAY_MS &&
            Math.abs(endUtc.getTime() - b.startUtc.getTime()) <= 120 * DAY_MS
        );

        let bandId: string;
        if (nearbyBand) {
          bandId = nearbyBand.id;
          if (startUtc < nearbyBand.startUtc) nearbyBand.startUtc = startUtc;
          if (endUtc > nearbyBand.endUtc) nearbyBand.endUtc = endUtc;
        } else {
          bandId = `${baseBandPrefix}-${Math.round(win.exactMs / DAY_MS)}`;
          ensureBand({
            id: bandId,
            kind: 'transit_conjunction',
            title: `Transiting ${p1Meta.name} ☌ ${p2Meta.name} · ${formatDegree(conjLon)}`,
            subtitle: `Hits ${hitSummary} · Tight orb ${formatOrb(primary.orb)}`,
            startUtc,
            endUtc,
            sensitiveDegree: conjLon,
            involvedBodies: Array.from(
              new Set<BodyId>([p1, p2, ...natalHits.map((h) => h.body)])
            ),
            weight: 10,
            uncertain: isUncertain,
          });
        }

        const coSkyLine =
          coSkyHits.length > 0
            ? `Co-occurring sky: ${coSkyHits
                .slice(0, 4)
                .map(
                  (c) =>
                    `${ASPECT_NAMES[c.asp].glyph} t.${BODY_META[c.body].name} (${formatOrb(c.orb)})`
                )
                .join(' · ')}`
            : null;

        const p1Speed = getPlanetSpeed(p1, exactDate, settings);
        const p2Speed = getPlanetSpeed(p2, exactDate, settings);

        allPinsWithPadding.push({
          id: makePinId([bandId, 'conj', Math.round(win.exactMs / DAY_MS)]),
          bandId,
          groupKey: `${bandId}::conj`,
          category: 'transit_conjunction',
          headline: `Transiting ${p1Meta.name} ☌ ${p2Meta.name} ${ASPECT_NAMES[primary.asp].name.toLowerCase()} Natal ${targetDisplay}`,
          shortLabel: `${p1Meta.glyph}☌${p2Meta.glyph} ${ASPECT_NAMES[primary.asp].glyph} ${targetMeta.abbr}`,
          triggerBody: p1,
          targetBody: primary.body,
          aspectDeg: primary.asp,
          aspectName: ASPECT_NAMES[primary.asp].name,
          triggerDegree: conjLon,
          targetDegree: natal.bodies[primary.body].longitude,
          startUtc,
          exactUtc: exactDate,
          endUtc,
          tightestOrb: primary.orb,
          isRetrograde: p1Speed < 0 || p2Speed < 0,
          weight:
            BODY_META[primary.body].isAngle || BODY_META[primary.body].isLuminary ? 10 : 9,
          uncertain: isUncertain,
          houseContext: describeBodyContext(natal, primary.body),
          involvedBodies: Array.from(
            new Set<BodyId>([p1, p2, ...natalHits.map((h) => h.body)])
          ),
          isFastMoonOnly: false,
          legDetails: [
            `Conjunction degree: ${formatDegree(conjLon)} (${p1Meta.abbr}–${p2Meta.abbr} orb ${formatOrb(win.tightestOrb)})`,
            ...natalHits.map(
              (h) =>
                `Natal hit: ${ASPECT_NAMES[h.asp].name} Natal ${
                  h.body === 'northNode' ? 'Nodal Axis' : BODY_META[h.body].name
                } (${formatDegree(natal.bodies[h.body].longitude)}, orb ${formatOrb(h.orb)})`
            ),
            ...(coSkyLine ? [coSkyLine] : []),
          ],
        });
      }
    }
  }

  // =========================================================================
  // E3. MAJOR OUTER-PLANET HARD TRANSITS (Saturn–Pluto 0°/90°/180° to Personal Planets, Angles & Nodal Axis)
  //     Rendered with full 1/3 · 2/3 Rx · 3/3 retrograde pass grouping
  // =========================================================================
  if (includeOuterHardTransits) {
    const activeSet = new Set(getActiveNatalBodies(natal));
    const coreAnchors: BodyId[] = [
      ...Array.from(
        new Set<BodyId>(['sun', 'moon', 'mercury', 'venus', 'mars', 'asc', 'mc', natal.chartRuler])
      ).filter((b) => activeSet.has(b)),
      'northNode',
      ...(includeChiron ? (['chiron'] as BodyId[]) : []),
    ];

    const outerOrbLimit = Math.min(orbs.station, orbs.hardAspect);

    for (const outer of HEAVY_OUTER_PLANETS) {
      for (const anchor of coreAnchors) {
        const anchorPos = natal.bodies[anchor];
        if (!anchorPos) continue;
        const anchorUncertain =
          (natal.chart.certainty === 'approx' || natal.chart.certainty === 'unknown') &&
          BODY_META[anchor].isAngle;
        const anchorDisplay = anchor === 'northNode' ? 'Nodal Axis' : BODY_META[anchor].name;

        for (const asp of [0, 90, 180]) {
          const bandId = `band-outer-${outer}-${asp}-${anchor}`;
          const pendingOuterPins: (TriggerPin & { groupKey: string })[] = [];

          scanTransitsToPoint({
            planets: [outer],
            targetDeg: anchorPos.longitude,
            aspectDeg: asp,
            maxOrb: outerOrbLimit,
            onHit: (planet, win, trigLon, isRx) => {
              const pMeta = BODY_META[planet];
              const aMeta = BODY_META[anchor];
              const aspInfo = ASPECT_NAMES[asp];

              pendingOuterPins.push({
                id: makePinId([bandId, Math.round(win.exactMs / DAY_MS)]),
                bandId,
                groupKey: `${bandId}::pass`,
                category: 'outer_hard_transit',
                headline: `Transiting ${pMeta.name} ${aspInfo.name.toLowerCase()} Natal ${anchorDisplay}`,
                shortLabel: `${pMeta.glyph} ${aspInfo.glyph} ${aMeta.abbr}`,
                triggerBody: planet,
                targetBody: anchor,
                aspectDeg: asp,
                aspectName: aspInfo.name,
                triggerDegree: trigLon,
                targetDegree: anchorPos.longitude,
                startUtc: new Date(win.startMs),
                exactUtc: new Date(win.exactMs),
                endUtc: new Date(win.endMs),
                tightestOrb: win.tightestOrb,
                isRetrograde: isRx,
                weight: 9,
                uncertain: anchorUncertain,
                houseContext: describeBodyContext(natal, anchor),
                involvedBodies: [planet, anchor],
                isFastMoonOnly: false,
                legDetails: [
                  `Transiting ${pMeta.name} at ${formatDegree(trigLon)} (${isRx ? 'Retrograde' : 'Direct'})`,
                  `${aspInfo.name} Natal ${anchorDisplay} at ${formatDegree(anchorPos.longitude)} (orb ${formatOrb(win.tightestOrb)})`,
                ],
              });
            },
          });

          const visibleOuter = pendingOuterPins.filter(
            (p) => p.endUtc >= rangeStart && p.startUtc <= rangeEnd
          );
          if (visibleOuter.length > 0) {
            const spanStart = new Date(
              Math.max(
                rangeStart.getTime(),
                Math.min(...visibleOuter.map((p) => p.startUtc.getTime()))
              )
            );
            const spanEnd = new Date(
              Math.min(
                rangeEnd.getTime(),
                Math.max(...visibleOuter.map((p) => p.endUtc.getTime()))
              )
            );
            ensureBand({
              id: bandId,
              kind: 'outer_hard_transit',
              title: `${BODY_META[outer].name} ${ASPECT_NAMES[asp].glyph} Natal ${anchorDisplay}`,
              subtitle: `Outer hard transit · Target ${formatDegree(anchorPos.longitude)}`,
              startUtc: spanStart,
              endUtc: spanEnd,
              sensitiveDegree: anchorPos.longitude,
              involvedBodies: [outer, anchor],
              weight: 9,
              uncertain: anchorUncertain,
            });
            allPinsWithPadding.push(...pendingOuterPins);
          }
        }
      }
    }
  }

  // =========================================================================
  // E4. OPT-IN CHIRON RETURN (0°) & CHIRON OPPOSITION (180°)
  // =========================================================================
  if (includeChiron && natal.bodies.chiron) {
    const natalChi = natal.bodies.chiron;
    const chiOrbLimit = Math.min(orbs.station, orbs.hardAspect);
    for (const asp of [0, 180]) {
      const bandId = `band-chiron-${asp === 0 ? 'return' : 'opposition'}`;
      const pendingChi: (TriggerPin & { groupKey: string })[] = [];

      scanTransitsToPoint({
        planets: ['chiron'],
        targetDeg: natalChi.longitude,
        aspectDeg: asp,
        maxOrb: chiOrbLimit,
        onHit: (_planet, win, trigLon, isRx) => {
          const isReturn = asp === 0;
          pendingChi.push({
            id: makePinId([bandId, Math.round(win.exactMs / DAY_MS)]),
            bandId,
            groupKey: `${bandId}::pass`,
            category: 'outer_hard_transit',
            headline: isReturn
              ? `Chiron Return (Transiting Chiron ☌ Natal Chiron)`
              : `Chiron Opposition (Transiting Chiron ☍ Natal Chiron)`,
            shortLabel: isReturn ? '⚷ Return' : '⚷ ☍ ⚷',
            triggerBody: 'chiron',
            targetBody: 'chiron',
            aspectDeg: asp,
            aspectName: isReturn ? 'Conjunction' : 'Opposition',
            triggerDegree: trigLon,
            targetDegree: natalChi.longitude,
            startUtc: new Date(win.startMs),
            exactUtc: new Date(win.exactMs),
            endUtc: new Date(win.endMs),
            tightestOrb: win.tightestOrb,
            isRetrograde: isRx,
            weight: 9,
            uncertain: false,
            houseContext: describeBodyContext(natal, 'chiron'),
            involvedBodies: ['chiron'],
            isFastMoonOnly: false,
            legDetails: [
              `Transiting Chiron at ${formatDegree(trigLon)} (${isRx ? 'Retrograde' : 'Direct'})`,
              `${isReturn ? 'Conjunction' : 'Opposition'} Natal Chiron at ${formatDegree(natalChi.longitude)} (orb ${formatOrb(win.tightestOrb)})`,
            ],
          });
        },
      });

      const visibleChi = pendingChi.filter(
        (p) => p.endUtc >= rangeStart && p.startUtc <= rangeEnd
      );
      if (visibleChi.length > 0) {
        ensureBand({
          id: bandId,
          kind: 'outer_hard_transit',
          title: asp === 0 ? `Chiron Return · ${formatDegree(natalChi.longitude)}` : `Chiron Opposition · ${formatDegree(natalChi.longitude)}`,
          subtitle: `Major Chiron cycle · Natal ⚷ ${formatDegree(natalChi.longitude)}`,
          startUtc: new Date(
            Math.max(rangeStart.getTime(), Math.min(...visibleChi.map((p) => p.startUtc.getTime())))
          ),
          endUtc: new Date(
            Math.min(rangeEnd.getTime(), Math.max(...visibleChi.map((p) => p.endUtc.getTime())))
          ),
          sensitiveDegree: natalChi.longitude,
          involvedBodies: ['chiron'],
          weight: 9,
          uncertain: false,
        });
        allPinsWithPadding.push(...pendingChi);
      }
    }
  }

  // =========================================================================
  // F. RETROGRADE TRIPLE-HIT PASS GROUPING (1/3, 2/3 Rx, 3/3)
  // =========================================================================
  const groupedByKey = new Map<string, (TriggerPin & { groupKey: string })[]>();
  for (const pin of allPinsWithPadding) {
    const arr = groupedByKey.get(pin.groupKey) ?? [];
    arr.push(pin);
    groupedByKey.set(pin.groupKey, arr);
  }

  const passGroups: PassGroup[] = [];

  for (const [key, list] of groupedByKey.entries()) {
    list.sort((a, b) => a.exactUtc.getTime() - b.exactUtc.getTime());
    if (list.length < 2) continue;

    // Cluster consecutive hits within 240 days (retrograde loops)
    let cluster: (TriggerPin & { groupKey: string })[] = [list[0]];
    const flushCluster = () => {
      if (cluster.length >= 2) {
        const total = cluster.length;
        const pgId = `pg-${key}-${cluster[0].exactUtc.toISOString().slice(0, 10)}`;
        const visibleInCluster: TriggerPin[] = [];
        cluster.forEach((p, idx) => {
          p.passGroupId = pgId;
          p.passIndex = idx + 1;
          p.passTotal = total;
          if (p.exactUtc >= rangeStart && p.exactUtc <= rangeEnd) {
            visibleInCluster.push(p);
          }
        });
        if (visibleInCluster.length >= 1) {
          passGroups.push({
            id: pgId,
            bandId: cluster[0].bandId,
            pinIds: visibleInCluster.map((p) => p.id),
            startUtc: new Date(
              Math.max(rangeStart.getTime(), cluster[0].exactUtc.getTime())
            ),
            endUtc: new Date(
              Math.min(rangeEnd.getTime(), cluster[cluster.length - 1].exactUtc.getTime())
            ),
            label: `${total}-pass arc`,
          });
        }
      }
      cluster = [];
    };

    for (let i = 1; i < list.length; i++) {
      const gapDays = (list[i].exactUtc.getTime() - list[i - 1].exactUtc.getTime()) / DAY_MS;
      if (gapDays <= 240) {
        cluster.push(list[i]);
      } else {
        flushCluster();
        cluster = [list[i]];
      }
    }
    flushCluster();
  }

  // Keep pins whose orb window intersects the viewed year
  const visiblePins: TriggerPin[] = allPinsWithPadding
    .filter((p) => p.endUtc >= rangeStart && p.startUtc <= rangeEnd)
    .map(({ groupKey: _gk, ...rest }) => rest)
    .sort((a, b) => a.exactUtc.getTime() - b.exactUtc.getTime());

  // Keep only bands that have at least one visible pin (or are progressed/eclipse context bands)
  const bandIdsWithPins = new Set(visiblePins.map((p) => p.bandId));
  const activeBands = bands
    .filter(
      (b) =>
        bandIdsWithPins.has(b.id) ||
        b.kind === 'eclipse_echo' ||
        b.kind === 'progressed_setup'
    )
    .sort((a, b) => {
      const kindRank: Record<SetupBand['kind'], number> = {
        eclipse_echo: 0,
        transit_conjunction: 1,
        outer_hard_transit: 2,
        natal_pattern: 3,
        station_arc: 4,
        progressed_setup: 5,
        transit_setup: 6,
      };
      const diff = kindRank[a.kind] - kindRank[b.kind];
      if (diff !== 0) return diff;
      return b.weight - a.weight;
    });

  // =========================================================================
  // G. CONVERGENCE / HOTSPOT DENSITY STRIP (52 weekly buckets across the year)
  // =========================================================================
  const hotspots = computeHotspotBuckets(visiblePins, rangeStart, rangeEnd);

  return {
    natal,
    year,
    rangeStart,
    rangeEnd,
    profection,
    sensitivePoints,
    bands: activeBands,
    pins: visiblePins,
    passGroups,
    hotspots,
    eclipsesInRange,
  };
}

/**
 * Computes 7-day convergence buckets so astrologers spot peak weeks in half a second.
 */
export function computeHotspotBuckets(
  pins: TriggerPin[],
  rangeStart: Date,
  rangeEnd: Date
): HotspotBucket[] {
  const buckets: HotspotBucket[] = [];
  const startMs = rangeStart.getTime();
  const endMs = rangeEnd.getTime();
  const bucketMs = 7 * DAY_MS;

  for (let t = startMs; t < endMs; t += bucketMs) {
    const bEnd = Math.min(endMs, t + bucketMs);
    const matched = pins.filter((p) => {
      if (p.isFastMoonOnly) return false;
      const ex = p.exactUtc.getTime();
      return ex >= t - 2 * DAY_MS && ex <= bEnd + 2 * DAY_MS;
    });

    // Count distinct setup bands so one band's duplicate pins don't inflate convergence
    const distinctBands = new Set(matched.map((p) => p.bandId));
    const score = matched.reduce((acc, p) => acc + p.weight, 0) + (distinctBands.size >= 2 ? distinctBands.size * 3 : 0);

    buckets.push({
      startUtc: new Date(t),
      endUtc: new Date(bEnd),
      score,
      pinCount: matched.length,
      pinIds: matched.map((p) => p.id),
    });
  }

  return buckets;
}
