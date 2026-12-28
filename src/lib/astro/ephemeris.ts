import * as Astronomy from 'astronomy-engine';
import type {
  BodyId,
  CalcSettings,
  ChartRecord,
  NatalBodyPosition,
  NatalChartData,
  PlanetId,
  ProfectionInfo,
} from '../../types/astro';
import {
  AYANAMSHA_J2000,
  DEFAULT_CALC_SETTINGS,
  PLANET_IDS,
  SIGNS,
  normalizeDeg,
  signedAngleDiff,
} from './constants';

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const TROPICAL_YEAR_DAYS = 365.24219878;
const J2000_MS = Date.UTC(2000, 0, 1, 12, 0, 0);
const C_AU_PER_DAY = 173.144632674;
const ROT_ECL_EQJ = Astronomy.Rotation_ECL_EQJ();

// Osculating J2000 ecliptic orbital elements for 2060 Chiron (JPL Horizons, epoch JD 2461200.5)
const CHIRON_EL = {
  epochJD: 2461200.5,
  a: 13.68426760850124,
  e: 0.3797656311453571,
  i: 6.930574468846328,
  om: 209.2961258613147,
  w: 339.2878326589729,
  ma: 216.7198966018106,
  n: 0.0194702593257484,
};

const CHIRON_PRE = (() => {
  const om = CHIRON_EL.om * DEG2RAD;
  const w = CHIRON_EL.w * DEG2RAD;
  const inc = CHIRON_EL.i * DEG2RAD;
  const cosO = Math.cos(om);
  const sinO = Math.sin(om);
  const cosW = Math.cos(w);
  const sinW = Math.sin(w);
  const cosI = Math.cos(inc);
  const sinI = Math.sin(inc);
  return {
    sqrtOneMinusE2: Math.sqrt(1 - CHIRON_EL.e * CHIRON_EL.e),
    Px: cosO * cosW - sinO * sinW * cosI,
    Py: sinO * cosW + cosO * sinW * cosI,
    Pz: sinW * sinI,
    Qx: -cosO * sinW - sinO * cosW * cosI,
    Qy: -sinO * sinW + cosO * cosW * cosI,
    Qz: cosW * sinI,
  };
})();

function solveKepler(Mrad: number, e: number): number {
  let M = Mrad % (2 * Math.PI);
  if (M > Math.PI) M -= 2 * Math.PI;
  if (M < -Math.PI) M += 2 * Math.PI;
  let E = M;
  for (let i = 0; i < 18; i++) {
    const dE = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    E -= dE;
    if (Math.abs(dE) < 1e-11) break;
  }
  return E;
}

function chironHelioEqj(jd: number, time: Astronomy.AstroTime): Astronomy.Vector {
  const Mdeg = CHIRON_EL.ma + CHIRON_EL.n * (jd - CHIRON_EL.epochJD);
  const E = solveKepler(Mdeg * DEG2RAD, CHIRON_EL.e);
  const xOrb = CHIRON_EL.a * (Math.cos(E) - CHIRON_EL.e);
  const yOrb = CHIRON_EL.a * CHIRON_PRE.sqrtOneMinusE2 * Math.sin(E);
  const xEcl = CHIRON_PRE.Px * xOrb + CHIRON_PRE.Qx * yOrb;
  const yEcl = CHIRON_PRE.Py * xOrb + CHIRON_PRE.Qy * yOrb;
  const zEcl = CHIRON_PRE.Pz * xOrb + CHIRON_PRE.Qz * yOrb;
  return Astronomy.RotateVector(ROT_ECL_EQJ, new Astronomy.Vector(xEcl, yEcl, zEcl, time));
}

export function getChironTropicalLongitude(date: Date): number {
  const jd = date.getTime() / 86_400_000 + 2440587.5;
  const time = Astronomy.MakeTime(date);
  const earthEqj = Astronomy.HelioVector(Astronomy.Body.Earth, time);

  let helio = chironHelioEqj(jd, time);
  const dx = helio.x - earthEqj.x;
  const dy = helio.y - earthEqj.y;
  const dz = helio.z - earthEqj.z;
  const tau = Math.sqrt(dx * dx + dy * dy + dz * dz) / C_AU_PER_DAY;

  helio = chironHelioEqj(jd - tau, time);
  const geoEqj = new Astronomy.Vector(
    helio.x - earthEqj.x,
    helio.y - earthEqj.y,
    helio.z - earthEqj.z,
    time
  );
  const ect = Astronomy.RotateVector(Astronomy.Rotation_EQJ_ECT(time), geoEqj);
  return normalizeDeg(Math.atan2(ect.y, ect.x) * RAD2DEG);
}

const ASTRO_BODY_MAP: Partial<Record<PlanetId, Astronomy.Body>> = {
  sun: Astronomy.Body.Sun,
  moon: Astronomy.Body.Moon,
  mercury: Astronomy.Body.Mercury,
  venus: Astronomy.Body.Venus,
  mars: Astronomy.Body.Mars,
  jupiter: Astronomy.Body.Jupiter,
  saturn: Astronomy.Body.Saturn,
  uranus: Astronomy.Body.Uranus,
  neptune: Astronomy.Body.Neptune,
  pluto: Astronomy.Body.Pluto,
};

/**
 * Computes the ayanamsha offset in degrees for sidereal zodiac calculations.
 */
export function getAyanamsha(date: Date, settings: CalcSettings): number {
  if (settings.zodiac !== 'sidereal') return 0;
  const yearsSinceJ2000 = (date.getTime() - J2000_MS) / (TROPICAL_YEAR_DAYS * 86400 * 1000);
  const base = AYANAMSHA_J2000[settings.ayanamsha]?.degAtJ2000 ?? AYANAMSHA_J2000.lahiri.degAtJ2000;
  // Standard general precession in longitude ~ 50.290966 arcsec / tropical year
  return base + (yearsSinceJ2000 * 50.290966) / 3600;
}

/**
 * Mean Lunar Ascending Node (Meeus Ch. 47) in true tropical ecliptic longitude of date.
 */
export function getMeanNorthNodeTropical(date: Date): number {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const T = (jd - 2451545.0) / 36525.0;
  const omega =
    125.0445479 -
    1934.1362891 * T +
    0.0020754 * T * T +
    (T * T * T) / 467441 -
    (T * T * T * T) / 60616000;
  return normalizeDeg(omega);
}

/**
 * True (osculating) Lunar Ascending Node computed from instantaneous geocentric
 * Moon position and velocity in the True Ecliptic of Date (ECT) frame.
 */
export function getTrueNorthNodeTropical(date: Date): number {
  const dtMs = 600_000; // 10 minutes
  const t0 = Astronomy.MakeTime(date);
  const tMinus = Astronomy.MakeTime(new Date(date.getTime() - dtMs));
  const tPlus = Astronomy.MakeTime(new Date(date.getTime() + dtMs));

  const rot = Astronomy.Rotation_EQJ_ECT(t0);
  const r0 = Astronomy.RotateVector(rot, Astronomy.GeoMoon(t0));
  const rMinus = Astronomy.RotateVector(rot, Astronomy.GeoMoon(tMinus));
  const rPlus = Astronomy.RotateVector(rot, Astronomy.GeoMoon(tPlus));

  const vx = rPlus.x - rMinus.x;
  const vy = rPlus.y - rMinus.y;
  const vz = rPlus.z - rMinus.z;

  // Angular momentum h = r x v
  const hx = r0.y * vz - r0.z * vy;
  const hy = r0.z * vx - r0.x * vz;

  // Ascending node vector n = k x h = (-hy, hx, 0)
  return normalizeDeg(Math.atan2(hx, -hy) * RAD2DEG);
}

/**
 * Tropical geocentric apparent ecliptic longitude of date (0..360) for any planet, Chiron, or lunar node.
 */
export function getTropicalLongitude(
  planet: PlanetId,
  date: Date,
  nodeMode: 'true' | 'mean' = 'true'
): number {
  if (planet === 'chiron') {
    return getChironTropicalLongitude(date);
  }
  if (planet === 'northNode') {
    return nodeMode === 'mean'
      ? getMeanNorthNodeTropical(date)
      : getTrueNorthNodeTropical(date);
  }
  if (planet === 'southNode') {
    return normalizeDeg(getTropicalLongitude('northNode', date, nodeMode) + 180);
  }

  const time = Astronomy.MakeTime(date);

  if (planet === 'sun') {
    return normalizeDeg(Astronomy.SunPosition(time).elon);
  }
  if (planet === 'moon') {
    return normalizeDeg(Astronomy.EclipticGeoMoon(time).lon);
  }

  const body = ASTRO_BODY_MAP[planet];
  if (!body) return 0;

  // GeoVector returns equatorial J2000 with aberration; rotate to true ecliptic of date (ECT)
  const vec = Astronomy.GeoVector(body, time, true);
  const rot = Astronomy.Rotation_EQJ_ECT(time);
  const ect = Astronomy.RotateVector(rot, vec);
  return normalizeDeg(Math.atan2(ect.y, ect.x) * RAD2DEG);
}

/**
 * Zodiac-adjusted longitude (Tropical or Sidereal).
 */
export function getPlanetLongitude(
  planet: PlanetId,
  date: Date,
  settings: CalcSettings = DEFAULT_CALC_SETTINGS
): number {
  const trop = getTropicalLongitude(planet, date, settings.nodeMode);
  const aya = getAyanamsha(date, settings);
  return normalizeDeg(trop - aya);
}

/**
 * Daily ecliptic speed in degrees/day via central finite difference.
 */
export function getPlanetSpeed(
  planet: PlanetId,
  date: Date,
  settings: CalcSettings = DEFAULT_CALC_SETTINGS
): number {
  const halfStepHours = planet === 'moon' ? 1 : 6;
  const halfStepMs = halfStepHours * 3600 * 1000;
  const d1 = new Date(date.getTime() - halfStepMs);
  const d2 = new Date(date.getTime() + halfStepMs);
  const lon1 = getPlanetLongitude(planet, d1, settings);
  const lon2 = getPlanetLongitude(planet, d2, settings);
  const delta = signedAngleDiff(lon2, lon1);
  return delta / ((halfStepHours * 2) / 24);
}

/**
 * Computes Ascendant, Midheaven, Descendant, Imum Coeli, and 12 house cusps.
 */
export function computeAnglesAndHouses(
  date: Date,
  latitude: number,
  longitude: number,
  settings: CalcSettings = DEFAULT_CALC_SETTINGS
): {
  asc: number;
  mc: number;
  dsc: number;
  ic: number;
  houseCusps: number[];
} {
  const time = Astronomy.MakeTime(date);
  const gastHours = Astronomy.SiderealTime(time);
  const ramcDeg = normalizeDeg(gastHours * 15 + longitude);
  const ramc = ramcDeg * DEG2RAD;
  const eps = Astronomy.e_tilt(time).tobl * DEG2RAD;
  const lat = Math.max(-65.9, Math.min(65.9, latitude)) * DEG2RAD;

  const mcTrop = normalizeDeg(
    Math.atan2(Math.sin(ramc), Math.cos(ramc) * Math.cos(eps)) * RAD2DEG
  );
  const ascTrop = normalizeDeg(
    Math.atan2(
      Math.cos(ramc),
      -(Math.sin(ramc) * Math.cos(eps) + Math.tan(lat) * Math.sin(eps))
    ) * RAD2DEG
  );

  const aya = getAyanamsha(date, settings);
  const asc = normalizeDeg(ascTrop - aya);
  const mc = normalizeDeg(mcTrop - aya);
  const dsc = normalizeDeg(asc + 180);
  const ic = normalizeDeg(mc + 180);

  let houseCusps: number[];
  if (settings.houseSystem === 'placidus' && Math.abs(latitude) < 65.5) {
    houseCusps = computePlacidusCusps(ramcDeg, eps, lat, ascTrop, mcTrop).map((c) =>
      normalizeDeg(c - aya)
    );
  } else if (settings.houseSystem === 'koch' && Math.abs(latitude) < 65.5) {
    houseCusps = computeKochCusps(ramcDeg, eps, lat, ascTrop, mcTrop).map((c) =>
      normalizeDeg(c - aya)
    );
  } else if (settings.houseSystem === 'equal') {
    houseCusps = Array.from({ length: 12 }, (_, i) => normalizeDeg(asc + i * 30));
  } else if (settings.houseSystem === 'whole_sign') {
    const ascSignStart = Math.floor(asc / 30) * 30;
    houseCusps = Array.from({ length: 12 }, (_, i) => normalizeDeg(ascSignStart + i * 30));
  } else {
    // Graceful polar fallback (|lat| >= 65.5°) to Equal houses
    houseCusps = Array.from({ length: 12 }, (_, i) => normalizeDeg(asc + i * 30));
  }

  return { asc, mc, dsc, ic, houseCusps };
}

function computeKochCusps(
  ramcDeg: number,
  eps: number,
  lat: number,
  ascTrop: number,
  mcTrop: number
): number[] {
  const declMc = Math.asin(Math.max(-1, Math.min(1, Math.sin(eps) * Math.sin(mcTrop * DEG2RAD))));
  const tanProduct = Math.tan(lat) * Math.tan(declMc);
  if (Math.abs(tanProduct) >= 0.9999) {
    return Array.from({ length: 12 }, (_, i) => normalizeDeg(ascTrop + i * 30));
  }

  const adMcDeg = Math.asin(tanProduct) * RAD2DEG;
  const dsa = 90 + adMcDeg;

  const ascAtRamc = (rDeg: number): number => {
    const r = normalizeDeg(rDeg) * DEG2RAD;
    return normalizeDeg(
      Math.atan2(
        Math.cos(r),
        -(Math.sin(r) * Math.cos(eps) + Math.tan(lat) * Math.sin(eps))
      ) * RAD2DEG
    );
  };

  const c11 = ascAtRamc(ramcDeg - (2 / 3) * dsa);
  const c12 = ascAtRamc(ramcDeg - (1 / 3) * dsa);
  const c2 = ascAtRamc(ramcDeg + (1 / 3) * dsa);
  const c3 = ascAtRamc(ramcDeg + (2 / 3) * dsa);

  return [
    ascTrop,
    c2,
    c3,
    normalizeDeg(mcTrop + 180),
    normalizeDeg(c11 + 180),
    normalizeDeg(c12 + 180),
    normalizeDeg(ascTrop + 180),
    normalizeDeg(c2 + 180),
    normalizeDeg(c3 + 180),
    mcTrop,
    c11,
    c12,
  ];
}

function computePlacidusCusps(
  ramcDeg: number,
  eps: number,
  lat: number,
  ascTrop: number,
  mcTrop: number
): number[] {
  const solveCusp = (f: number, isUpper: boolean): number => {
    // Iterative Placidus semi-arc solver
    let ra = normalizeDeg(ramcDeg + (isUpper ? f * 90 : 180 - f * 90));
    for (let i = 0; i < 20; i++) {
      const raRad = ra * DEG2RAD;
      const decl = Math.atan(Math.tan(eps) * Math.sin(raRad));
      const arg = Math.max(-0.9999, Math.min(0.9999, Math.tan(decl) * Math.tan(lat)));
      const ad = Math.asin(arg) * RAD2DEG;
      const semiArc = isUpper ? 90 + ad : 90 - ad;
      const nextRa = isUpper
        ? normalizeDeg(ramcDeg + f * semiArc)
        : normalizeDeg(ramcDeg + 180 - f * semiArc);
      if (Math.abs(signedAngleDiff(nextRa, ra)) < 1e-4) {
        ra = nextRa;
        break;
      }
      ra = nextRa;
    }
    const raRad = ra * DEG2RAD;
    return normalizeDeg(Math.atan2(Math.sin(raRad), Math.cos(raRad) * Math.cos(eps)) * RAD2DEG);
  };

  const c11 = solveCusp(1 / 3, true);
  const c12 = solveCusp(2 / 3, true);
  const c2 = solveCusp(2 / 3, false);
  const c3 = solveCusp(1 / 3, false);

  return [
    ascTrop,
    c2,
    c3,
    normalizeDeg(mcTrop + 180),
    normalizeDeg(c11 + 180),
    normalizeDeg(c12 + 180),
    normalizeDeg(ascTrop + 180),
    normalizeDeg(c2 + 180),
    normalizeDeg(c3 + 180),
    mcTrop,
    c11,
    c12,
  ];
}

export function findHouseForDegree(
  deg: number,
  houseCusps: number[],
  houseSystem: CalcSettings['houseSystem']
): number {
  const norm = normalizeDeg(deg);
  if (houseSystem === 'whole_sign') {
    const sign1 = Math.floor(houseCusps[0] / 30);
    const signD = Math.floor(norm / 30);
    return ((signD - sign1 + 12) % 12) + 1;
  }
  for (let i = 0; i < 12; i++) {
    const start = houseCusps[i];
    const end = houseCusps[(i + 1) % 12];
    const span = normalizeDeg(end - start);
    const offset = normalizeDeg(norm - start);
    if (offset < span) {
      return i + 1;
    }
  }
  return 1;
}

/**
 * Resolves local birthDate (YYYY-MM-DD) + birthTime (HH:mm) + IANA timezone (or UTC±HH:mm)
 * into an exact UTC Date.
 */
export function resolveBirthUtc(
  birthDate: string,
  birthTime: string,
  timezone: string
): Date {
  const [yStr, mStr, dStr] = birthDate.split('-');
  const year = parseInt(yStr, 10) || 1990;
  const month = parseInt(mStr, 10) || 1;
  const day = parseInt(dStr, 10) || 1;

  const timeParts = (birthTime || '12:00').split(':');
  const hour = parseInt(timeParts[0], 10) || 0;
  const minute = parseInt(timeParts[1], 10) || 0;

  // Handle fixed offset strings like "UTC+02:00", "+05:30", "UTC-4"
  const fixedMatch = timezone.trim().match(/^(?:UTC|GMT)?\s*([+-])\s*(\d{1,2})(?::?(\d{2}))?$/i);
  if (fixedMatch) {
    const sign = fixedMatch[1] === '+' ? 1 : -1;
    const offH = parseInt(fixedMatch[2], 10);
    const offM = parseInt(fixedMatch[3] || '0', 10);
    const offsetMinutes = sign * (offH * 60 + offM);
    return new Date(Date.UTC(year, month - 1, day, hour, minute) - offsetMinutes * 60_000);
  }

  if (!timezone || timezone === 'UTC' || timezone === 'Etc/UTC') {
    return new Date(Date.UTC(year, month - 1, day, hour, minute));
  }

  try {
    // Two-pass Intl resolution for exact DST handling
    const targetWallMs = Date.UTC(year, month - 1, day, hour, minute);
    let guessMs = targetWallMs;
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });

    for (let i = 0; i < 3; i++) {
      const parts = fmt.formatToParts(new Date(guessMs));
      const get = (type: string) => {
        const val = parseInt(parts.find((p) => p.type === type)?.value || '0', 10);
        return type === 'hour' && val === 24 ? 0 : val;
      };
      const wallAtGuess = Date.UTC(
        get('year'),
        get('month') - 1,
        get('day'),
        get('hour'),
        get('minute'),
        get('second')
      );
      const diff = targetWallMs - wallAtGuess;
      if (Math.abs(diff) < 1000) break;
      guessMs += diff;
    }
    return new Date(guessMs);
  } catch {
    return new Date(Date.UTC(year, month - 1, day, hour, minute));
  }
}

/**
 * Calculates full natal chart positions, house cusps, rulerships, and chart ruler.
 */
export function computeNatalChart(
  chart: ChartRecord,
  settings: CalcSettings = DEFAULT_CALC_SETTINGS
): NatalChartData {
  const utcDate = chart.utcIso
    ? new Date(chart.utcIso)
    : resolveBirthUtc(chart.birthDate, chart.certainty === 'unknown' ? '12:00' : chart.birthTime, chart.timezone);

  const { asc, mc, dsc, ic, houseCusps } = computeAnglesAndHouses(
    utcDate,
    chart.latitude,
    chart.longitude,
    settings
  );

  // Map which Whole-Sign / cusp houses each traditional planet rules
  const houseRulershipMap: Record<PlanetId, number[]> = {
    sun: [],
    moon: [],
    mercury: [],
    venus: [],
    mars: [],
    jupiter: [],
    saturn: [],
    uranus: [],
    neptune: [],
    pluto: [],
    chiron: [],
    northNode: [],
    southNode: [],
  };

  if (chart.certainty !== 'unknown') {
    for (let h = 0; h < 12; h++) {
      const signIdx = Math.floor(normalizeDeg(houseCusps[h]) / 30);
      const ruler = SIGNS[signIdx].ruler;
      houseRulershipMap[ruler].push(h + 1);
    }
  }

  const bodies = {} as Record<BodyId, NatalBodyPosition>;

  for (const id of PLANET_IDS) {
    const lon = getPlanetLongitude(id, utcDate, settings);
    const speed = getPlanetSpeed(id, utcDate, settings);
    const signIndex = Math.floor(lon / 30);
    bodies[id] = {
      id,
      longitude: lon,
      speed,
      retrograde: speed < 0,
      signIndex,
      degreeInSign: lon - signIndex * 30,
      house: chart.certainty === 'unknown' ? 0 : findHouseForDegree(lon, houseCusps, settings.houseSystem),
      rulesHouses: houseRulershipMap[id],
    };
  }

  const anglePairs: [BodyId, number, number][] = [
    ['asc', asc, 1],
    ['mc', mc, 10],
    ['dsc', dsc, 7],
    ['ic', ic, 4],
  ];

  for (const [id, lon, defaultHouse] of anglePairs) {
    const signIndex = Math.floor(lon / 30);
    bodies[id] = {
      id,
      longitude: lon,
      speed: 0,
      retrograde: false,
      signIndex,
      degreeInSign: lon - signIndex * 30,
      house: chart.certainty === 'unknown' ? 0 : defaultHouse,
      rulesHouses: [],
    };
  }

  const ascSignIndex =
    chart.certainty === 'unknown'
      ? bodies.sun.signIndex
      : Math.floor(asc / 30);
  const chartRuler = SIGNS[ascSignIndex].ruler;

  return {
    chart,
    utcDate,
    settings,
    bodies,
    houseCusps,
    ascSignIndex,
    chartRuler,
    natalPatterns: [],
  };
}

/**
 * Secondary Progressed positions (1 day after birth = 1 tropical year of life).
 */
export function computeProgressedPositions(
  natal: NatalChartData,
  targetDate: Date
): Record<'sun' | 'moon' | 'mercury' | 'venus' | 'mars', number> {
  const ageYears =
    (targetDate.getTime() - natal.utcDate.getTime()) / (TROPICAL_YEAR_DAYS * 86400 * 1000);
  const progressedUtc = new Date(natal.utcDate.getTime() + ageYears * 86400 * 1000);

  return {
    sun: getPlanetLongitude('sun', progressedUtc, natal.settings),
    moon: getPlanetLongitude('moon', progressedUtc, natal.settings),
    mercury: getPlanetLongitude('mercury', progressedUtc, natal.settings),
    venus: getPlanetLongitude('venus', progressedUtc, natal.settings),
    mars: getPlanetLongitude('mars', progressedUtc, natal.settings),
  };
}

/**
 * Annual Profection (Lord of the Year) for a calendar year.
 * Uses Whole Sign houses from ASC (or Sun sign if birth time is unknown).
 */
export function computeAnnualProfection(
  natal: NatalChartData,
  year: number
): ProfectionInfo {
  const [bY, bM, bD] = natal.chart.birthDate.split('-').map((n) => parseInt(n, 10));
  const birthdayInYear = new Date(Date.UTC(year, (bM || 1) - 1, bD || 1, 12, 0, 0));

  const ageStart = Math.max(0, year - (bY || 1990) - 1);
  const ageAfterBday = Math.max(0, year - (bY || 1990));

  const startHouse = (ageStart % 12) + 1;
  const startSign = (natal.ascSignIndex + (ageStart % 12)) % 12;
  const startLord = SIGNS[startSign].ruler;

  const afterHouse = (ageAfterBday % 12) + 1;
  const afterSign = (natal.ascSignIndex + (ageAfterBday % 12)) % 12;
  const afterLord = SIGNS[afterSign].ruler;

  const isJan1Birthday = (bM || 1) === 1 && (bD || 1) === 1;

  if (isJan1Birthday || ageStart === ageAfterBday) {
    return {
      year,
      primaryLord: afterLord,
      primaryHouse: afterHouse,
      primarySignIndex: afterSign,
      activeLords: [afterLord],
    };
  }

  // Primary lord is whichever governs the majority of the calendar year
  const bdayDayOfYear = ((bM || 1) - 1) * 30.4 + (bD || 1);
  const afterDominates = bdayDayOfYear <= 182;

  const activeLords = Array.from(new Set<PlanetId>([startLord, afterLord]));

  return afterDominates
    ? {
        year,
        primaryLord: afterLord,
        primaryHouse: afterHouse,
        primarySignIndex: afterSign,
        secondaryLord: startLord,
        secondaryHouse: startHouse,
        secondarySignIndex: startSign,
        transitionDate: birthdayInYear,
        activeLords,
      }
    : {
        year,
        primaryLord: startLord,
        primaryHouse: startHouse,
        primarySignIndex: startSign,
        secondaryLord: afterLord,
        secondaryHouse: afterHouse,
        secondarySignIndex: afterSign,
        transitionDate: birthdayInYear,
        activeLords,
      };
}
