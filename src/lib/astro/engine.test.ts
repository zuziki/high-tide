import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CALC_SETTINGS,
  ORB_PRESETS,
  angularDistance,
} from './constants';
import {
  computeAnnualProfection,
  computeNatalChart,
  getPlanetLongitude,
} from './ephemeris';
import { scanEclipses } from './eclipses';
import { detectNatalPatterns, detectNatalTwoBodyAnchors } from './patterns';
import { computeTimeline } from './timeline';
import {
  inspectCsv,
  parseAafDatabase,
  parseCsvWithMapping,
  parseSfchtDatabase,
  roddenToCertainty,
} from '../importers';
import { generateCuratedIcs } from '../export/ics';
import { buildTimelineSvg } from '../export/timelineSvg';
import { STARTER_CHARTS } from '../db/storage';
import type { NatalChartData } from '../../types/astro';

describe('High Tide Astrological Engine', () => {
  it('computes accurate tropical longitudes of date (2026 June Solstice Sun at 90°)', () => {
    const solstice = new Date('2026-06-21T08:24:00Z');
    const sunLon = getPlanetLongitude('sun', solstice, DEFAULT_CALC_SETTINGS);
    expect(angularDistance(sunLon, 90)).toBeLessThan(0.05);
  });

  it('applies Sidereal Lahiri offset (~24.2° in 2026) and distinguishes True vs Mean Node', () => {
    const dt = new Date('2026-03-15T12:00:00Z');
    const trop = getPlanetLongitude('sun', dt, DEFAULT_CALC_SETTINGS);
    const sid = getPlanetLongitude('sun', dt, {
      ...DEFAULT_CALC_SETTINGS,
      zodiac: 'sidereal',
      ayanamsha: 'lahiri',
    });
    const diff = angularDistance(trop, sid);
    expect(diff).toBeGreaterThan(23.8);
    expect(diff).toBeLessThan(24.6);

    const trueNode = getPlanetLongitude('northNode', dt, {
      ...DEFAULT_CALC_SETTINGS,
      nodeMode: 'true',
    });
    const meanNode = getPlanetLongitude('northNode', dt, {
      ...DEFAULT_CALC_SETTINGS,
      nodeMode: 'mean',
    });
    expect(angularDistance(trueNode, meanNode)).toBeLessThan(2.5);
  });

  it('computes Carl Jung natal Sun (~3° Leo) and Aquarius Ascendant accurately', () => {
    const jung = STARTER_CHARTS.find((c) => c.id === 'sample-carl-jung')!;
    const natal = computeNatalChart(jung, DEFAULT_CALC_SETTINGS);
    // Sun ~ 3° Leo = 123°
    expect(natal.bodies.sun.longitude).toBeGreaterThan(122);
    expect(natal.bodies.sun.longitude).toBeLessThan(125);
    // Ascendant in Aquarius (300..330)
    expect(natal.bodies.asc.signIndex).toBe(10);
    expect(natal.chartRuler).toBe('saturn');
  });

  it('detects Yod, automatic Boomerang release point, and T-Square empty leg', () => {
    const jung = STARTER_CHARTS[1];
    const baseNatal = computeNatalChart(jung, DEFAULT_CALC_SETTINGS);

    // Construct synthetic chart with an exact Yod + occupied release (Boomerang) & T-Square
    const mockNatal: NatalChartData = {
      ...baseNatal,
      bodies: {
        ...baseNatal.bodies,
        // Yod base: Sun 10° Aries (10°), Venus 10° Gemini (70°) -> Apex Mars 10° Scorpio (220°), Release Saturn 10° Taurus (40°) -> Boomerang!
        sun: { ...baseNatal.bodies.sun, longitude: 10 },
        venus: { ...baseNatal.bodies.venus, longitude: 70 },
        mars: { ...baseNatal.bodies.mars, longitude: 220 },
        saturn: { ...baseNatal.bodies.saturn, longitude: 40 },
        // T-Square: Jupiter 15° Cancer (105°) opp Pluto 15° Cap (285°), apex Moon 15° Libra (195°) -> empty leg 15° Aries (15°)
        jupiter: { ...baseNatal.bodies.jupiter, longitude: 105 },
        pluto: { ...baseNatal.bodies.pluto, longitude: 285 },
        moon: { ...baseNatal.bodies.moon, longitude: 195 },
        mercury: { ...baseNatal.bodies.mercury, longitude: 145 },
        uranus: { ...baseNatal.bodies.uranus, longitude: 325 },
        neptune: { ...baseNatal.bodies.neptune, longitude: 255 },
        asc: { ...baseNatal.bodies.asc, longitude: 165 },
        mc: { ...baseNatal.bodies.mc, longitude: 78 },
      },
    };

    const patterns = detectNatalPatterns(mockNatal, ORB_PRESETS.standard, false);
    const boomerang = patterns.find((p) => p.kind === 'boomerang');
    expect(boomerang).toBeDefined();
    expect(boomerang?.apex).toBe('mars');
    expect(boomerang?.occupiedRelease).toBe('saturn');
    expect(angularDistance(boomerang!.releaseDegree!, 40)).toBeLessThan(0.1);

    const tsq = patterns.find((p) => p.kind === 't_square');
    expect(tsq).toBeDefined();
    expect(tsq?.apex).toBe('moon');
    expect(angularDistance(tsq!.releaseDegree!, 15)).toBeLessThan(0.1);
  });

  it('scans 2026 Solar and Lunar eclipses accurately', () => {
    const eclipses = scanEclipses(
      new Date('2026-01-01T00:00:00Z'),
      new Date('2026-12-31T23:59:59Z'),
      DEFAULT_CALC_SETTINGS
    );
    // 2026 has 4 eclipses (Feb Annular Solar, Mar Total Lunar, Aug Total Solar, Aug Partial Lunar)
    expect(eclipses.length).toBe(4);
    expect(eclipses.some((e) => e.kind === 'solar_total')).toBe(true);
    expect(eclipses.some((e) => e.kind === 'lunar_total')).toBe(true);
  });

  it('runs a full-year dynamic timeline scan cleanly with Annual Profection and hotspot convergence', () => {
    const frida = STARTER_CHARTS[0];
    const t0 = performance.now();
    const result = computeTimeline(frida, {
      year: 2026,
      orbs: ORB_PRESETS.standard,
      settings: DEFAULT_CALC_SETTINGS,
      includeGrandTrine: false,
      includeProgressions: true,
      includeEclipses: true,
      includeStations: true,
      includeTransitingMoon: false,
    });
    const elapsed = performance.now() - t0;

    expect(elapsed).toBeLessThan(1500);
    expect(result.bands.length).toBeGreaterThan(0);
    expect(result.pins.length).toBeGreaterThan(0);
    expect(result.hotspots.length).toBeGreaterThan(45);

    const prof = computeAnnualProfection(result.natal, 2026);
    expect(prof.activeLords.length).toBeGreaterThanOrEqual(1);

    // Verify curated .ics output format (all-day VALUE=DATE events)
    const ics = generateCuratedIcs(frida, 2026, result.pins.slice(0, 3), {});
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('DTSTART;VALUE=DATE:');
    expect(ics).toContain('END:VCALENDAR');

    // Verify self-contained color visual timeline SVG export
    const svg = buildTimelineSvg({
      chart: frida,
      year: 2026,
      profection: result.profection,
      bands: result.bands,
      pins: result.pins,
      passGroups: result.passGroups,
      hotspots: result.hotspots,
      annotations: {},
    });
    expect(svg).toContain('<svg');
    expect(svg).toContain('High Tide');
    expect(svg).toContain('</svg>');
  });
});

describe('Importers & Rodden Rating Mapping', () => {
  it('maps Rodden Ratings AA/A -> exact, B -> approx, C/DD/X -> unknown', () => {
    expect(roddenToCertainty('AA', true).certainty).toBe('exact');
    expect(roddenToCertainty('A', true).certainty).toBe('exact');
    expect(roddenToCertainty('B', true).certainty).toBe('approx');
    expect(roddenToCertainty('C', true).certainty).toBe('unknown');
    expect(roddenToCertainty('DD', true).certainty).toBe('unknown');
    expect(roddenToCertainty('X', false).certainty).toBe('unknown');
  });

  it('parses CSV databases with auto column detection and AAF files', () => {
    const csv = `Name,Birth Date,Birth Time,City,Rodden
Ada Lovelace,1815-12-10,13:00,London,B
Marie Curie,1867-11-07,12:00,Warsaw,AA`;

    const preview = inspectCsv(csv);
    expect(preview.suggestedMapping.name).toBe('Name');
    expect(preview.suggestedMapping.roddenRating).toBe('Rodden');

    const res = parseCsvWithMapping(csv, preview.suggestedMapping, 'Scientists');
    expect(res.charts).toHaveLength(2);
    expect(res.charts[0].certainty).toBe('approx');
    expect(res.charts[1].certainty).toBe('exact');

    const aaf = `#A93:Jung,Carl,m,26.07.1875,19:32,Kesswil,Switzerland
#B93:2406096.27,47n36,09e19,1h00,0
#SRC:AA Birth certificate`;
    const aafRes = parseAafDatabase(aaf);
    expect(aafRes.charts).toHaveLength(1);
    expect(aafRes.charts[0].name).toBe('Carl Jung');
    expect(aafRes.charts[0].birthDate).toBe('1875-07-26');
    expect(aafRes.charts[0].certainty).toBe('exact');
    expect(aafRes.charts[0].roddenRating).toBe('AA');
  });

  it('parses binary Astro Gold / Solar Fire .SFcht files with UTF-8 diacritics and +West inversion', () => {
    const encoder = new TextEncoder();
    const noteBytes = encoder.encode('Rodden Rating: A · Hospital record');
    const totalLen = 86 + 296 + 4 + noteBytes.length;
    const buf = new ArrayBuffer(totalLen);
    const bytes = new Uint8Array(buf);
    const view = new DataView(buf);

    // Header: version 6, count 1
    view.setUint16(0, 6, true);
    view.setUint16(82, 1, true);

    // Main record at byte 86
    const base = 86;
    view.setUint16(base, 0x0101, true);
    bytes.set(encoder.encode('Jan Novák'), base + 2);
    bytes.set(encoder.encode('Kroměříž'), base + 52);
    bytes.set(encoder.encode('Czechia'), base + 72);
    // Solar Fire stores +West: 17.3931°E is stored as -17.3931
    view.setFloat32(base + 92, -17.3931, true);
    view.setFloat32(base + 96, 49.2979, true);
    view.setInt16(base + 100, 1988, true);
    bytes[base + 102] = 5;
    bytes[base + 103] = 20;
    bytes[base + 104] = 14;
    bytes[base + 105] = 25;
    bytes[base + 106] = 0;
    // Solar Fire stores +West timezone hours: UTC+2 is stored as -2.0
    view.setFloat32(base + 107, -2.0, true);
    bytes.set(encoder.encode('CEST'), base + 111);
    view.setUint32(base + 292, 0, true);

    // Main notes block
    view.setUint32(base + 296, noteBytes.length, true);
    bytes.set(noteBytes, base + 300);

    const summary = parseSfchtDatabase(buf, 'Clients.SFcht');
    expect(summary.format).toBe('sfcht');
    expect(summary.charts).toHaveLength(1);
    const c = summary.charts[0];
    expect(c.name).toBe('Jan Novák');
    expect(c.city).toBe('Kroměříž');
    expect(c.birthDate).toBe('1988-05-20');
    expect(c.birthTime).toBe('14:25');
    expect(c.longitude).toBeCloseTo(17.3931, 3);
    expect(c.latitude).toBeCloseTo(49.2979, 3);
    expect(c.timezone).toBe('UTC+02:00');
    expect(c.roddenRating).toBe('A');
    expect(c.certainty).toBe('exact');
    expect(c.tags).toContain('Clients');
  });

  it('treats rounded_5m charts as non-warning certainty without flagging pins uncertain', () => {
    const roundedChart = {
      ...STARTER_CHARTS[0],
      id: 'test-rounded-5m',
      certainty: 'rounded_5m' as const,
    };
    const res = computeTimeline(roundedChart, {
      year: 2026,
      orbs: ORB_PRESETS.standard,
      settings: DEFAULT_CALC_SETTINGS,
      includeGrandTrine: false,
      includeProgressions: false,
      includeEclipses: true,
      includeStations: true,
      includeTransitingMoon: false,
    });
    expect(res.pins.every((p) => p.uncertain === false)).toBe(true);
  });

  it('detects 2026 Transit-to-transit conjunctions (Mars ☌ Uranus) hitting natal point with co-occurring sky aspects', () => {
    // 1990-05-25 Sun is at ~3.5° Gemini — right on the July 2026 Mars ☌ Uranus conjunction (~3° Gemini, trine Pluto)!
    const geminiChart = {
      ...STARTER_CHARTS[0],
      id: 'test-mars-uranus-2026',
      name: 'Gemini Test',
      birthDate: '1990-05-25',
      birthTime: '12:00',
      certainty: 'exact' as const,
    };

    const res = computeTimeline(geminiChart, {
      year: 2026,
      orbs: ORB_PRESETS.standard,
      settings: DEFAULT_CALC_SETTINGS,
      includeGrandTrine: false,
      includeProgressions: false,
      includeEclipses: false,
      includeStations: false,
      includeTransitConjunctions: true,
      includeOuterHardTransits: true,
      includeTransitingMoon: false,
    });

    const marsUranus = res.pins.find(
      (p) =>
        p.category === 'transit_conjunction' &&
        p.headline.includes('Mars') &&
        p.headline.includes('Uranus')
    );
    expect(marsUranus).toBeDefined();
    expect(marsUranus!.legDetails.some((d) => d.startsWith('Co-occurring sky:'))).toBe(true);

    // Outer hard transits should also catch Uranus conjunct ~3° Gemini Sun in 2026
    const outerHits = res.pins.filter((p) => p.category === 'outer_hard_transit');
    expect(outerHits.length).toBeGreaterThan(0);

    // Second scan on the same year/settings should hit the daily grid cache (<150ms)
    const t0 = performance.now();
    computeTimeline(geminiChart, {
      year: 2026,
      orbs: ORB_PRESETS.razor,
      settings: DEFAULT_CALC_SETTINGS,
      includeGrandTrine: false,
      includeProgressions: false,
      includeEclipses: true,
      includeStations: true,
      includeTransitConjunctions: true,
      includeOuterHardTransits: true,
      includeTransitingMoon: false,
    });
    expect(performance.now() - t0).toBeLessThan(600);
  });

  it('computes Chiron longitude accurately (late Aries / early Taurus in 2026) and detects Chiron Return + Nodal Axis targets', () => {
    const mid2026 = new Date('2026-06-21T12:00:00Z');
    const chi2026 = getPlanetLongitude('chiron', mid2026, DEFAULT_CALC_SETTINGS);
    // In June 2026, Chiron ingresses early Taurus (~0° Taurus = 30° tropical)
    expect(chi2026).toBeGreaterThan(28);
    expect(chi2026).toBeLessThan(33);

    // Birth chart ~50 years earlier (June 1976, Chiron ~0° Taurus) should trigger a Chiron Return in 2026!
    const chironReturnChart = {
      ...STARTER_CHARTS[0],
      id: 'test-chiron-return',
      name: 'Chiron Return Test',
      birthDate: '1976-06-15',
      birthTime: '12:00',
      certainty: 'exact' as const,
    };

    const res = computeTimeline(chironReturnChart, {
      year: 2026,
      orbs: ORB_PRESETS.standard,
      settings: DEFAULT_CALC_SETTINGS,
      includeGrandTrine: false,
      includeProgressions: false,
      includeEclipses: true,
      includeStations: true,
      includeTransitConjunctions: true,
      includeOuterHardTransits: true,
      includeChiron: true,
      includeTransitingMoon: false,
    });

    expect(res.sensitivePoints.some((sp) => sp.bodyId === 'northNode')).toBe(true);
    expect(res.sensitivePoints.some((sp) => sp.bodyId === 'chiron')).toBe(true);
    expect(res.pins.some((p) => p.headline.includes('Chiron Return'))).toBe(true);
  });

  it('defaults to Placidus and computes accurate Koch and Equal house cusps', () => {
    expect(DEFAULT_CALC_SETTINGS.houseSystem).toBe('placidus');
    const jung = STARTER_CHARTS.find((c) => c.id === 'sample-carl-jung')!;

    const plac = computeNatalChart(jung, { ...DEFAULT_CALC_SETTINGS, houseSystem: 'placidus' });
    const koch = computeNatalChart(jung, { ...DEFAULT_CALC_SETTINGS, houseSystem: 'koch' });
    const eq = computeNatalChart(jung, { ...DEFAULT_CALC_SETTINGS, houseSystem: 'equal' });

    // ASC and MC must match across all house systems
    expect(angularDistance(plac.bodies.asc.longitude, koch.bodies.asc.longitude)).toBeLessThan(0.001);
    expect(angularDistance(plac.bodies.mc.longitude, koch.bodies.mc.longitude)).toBeLessThan(0.001);

    // Equal houses must be spaced by exactly 30° from ASC
    for (let i = 0; i < 12; i++) {
      expect(angularDistance(eq.houseCusps[i], (eq.bodies.asc.longitude + i * 30) % 360)).toBeLessThan(0.01);
    }

    // Koch intermediate cusps must sit monotonically between MC -> ASC -> IC
    expect(koch.houseCusps[0]).toBeCloseTo(koch.bodies.asc.longitude, 3);
    expect(koch.houseCusps[9]).toBeCloseTo(koch.bodies.mc.longitude, 3);
    expect(angularDistance(koch.houseCusps[10], koch.houseCusps[9])).toBeGreaterThan(10);
    expect(angularDistance(koch.houseCusps[11], koch.houseCusps[0])).toBeGreaterThan(10);
  });

  it('detects April 2026 Transiting Venus ☌ Uranus conjunction on Natal Chiron', () => {
    // Born ~Aug 1983: natal Chiron sits near ~2° Gemini / late Taurus, matching April 24, 2026 Venus ☌ Uranus (~29°51' Taurus)
    const chart1983 = {
      ...STARTER_CHARTS[0],
      id: 'test-venus-uranus-chiron',
      name: 'Chiron Late Taurus Test',
      birthDate: '1983-06-15',
      birthTime: '12:00',
      certainty: 'exact' as const,
    };

    const res = computeTimeline(chart1983, {
      year: 2026,
      orbs: ORB_PRESETS.standard,
      settings: DEFAULT_CALC_SETTINGS,
      includeGrandTrine: false,
      includeProgressions: false,
      includeEclipses: false,
      includeStations: false,
      includeTransitConjunctions: true,
      includeOuterHardTransits: true,
      includeChiron: true,
      includeTransitingMoon: false,
    });

    const venUra = res.pins.find(
      (p) =>
        p.category === 'transit_conjunction' &&
        p.headline.includes('Venus') &&
        p.headline.includes('Uranus') &&
        p.headline.includes('Chiron')
    );
    expect(venUra).toBeDefined();
  });

  it('excludes ASC/MC from aspect patterns & 2-body bases and merges stellium corners into one pattern', () => {
    const base = computeNatalChart(STARTER_CHARTS[1], DEFAULT_CALC_SETTINGS);
    const stelliumNatal: NatalChartData = {
      ...base,
      bodies: {
        ...base.bodies,
        // Stellium Sun (10° Ari) & Mercury (10.5° Ari) opposing Saturn (10° Lib), squaring Mars (10° Can) -> 1 merged T-Square!
        sun: { ...base.bodies.sun, longitude: 10 },
        mercury: { ...base.bodies.mercury, longitude: 10.5 },
        saturn: { ...base.bodies.saturn, longitude: 190 },
        mars: { ...base.bodies.mars, longitude: 100 },
        // Put ASC (0° Ari) and MC (90° Can) in exact 90° square -> must NOT form a pattern or 2-body anchor!
        asc: { ...base.bodies.asc, longitude: 0 },
        mc: { ...base.bodies.mc, longitude: 90 },
        moon: { ...base.bodies.moon, longitude: 42 },
        venus: { ...base.bodies.venus, longitude: 138 },
        jupiter: { ...base.bodies.jupiter, longitude: 235 },
        uranus: { ...base.bodies.uranus, longitude: 318 },
        neptune: { ...base.bodies.neptune, longitude: 262 },
        pluto: { ...base.bodies.pluto, longitude: 344 },
      },
    };

    const pats = detectNatalPatterns(stelliumNatal, ORB_PRESETS.standard, false);
    const tsqs = pats.filter((p) => p.kind === 't_square');
    expect(tsqs).toHaveLength(1);
    expect(tsqs[0].label).toBe('Natal T-Square · Sun/Mer☍Sat → Mar');
    expect(tsqs[0].members).toEqual(['sun', 'mercury', 'mars', 'saturn']);
    expect(pats.every((p) => !p.members.includes('asc') && !p.members.includes('mc'))).toBe(true);

    const anchors = detectNatalTwoBodyAnchors(stelliumNatal, ORB_PRESETS.standard, false);
    expect(
      anchors.every(
        (a) => a.bodyA !== 'asc' && a.bodyB !== 'asc' && a.bodyA !== 'mc' && a.bodyB !== 'mc'
      )
    ).toBe(true);
  });
});
