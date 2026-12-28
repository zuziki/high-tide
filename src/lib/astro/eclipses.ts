import * as Astronomy from 'astronomy-engine';
import type { CalcSettings, EclipseEvent, EclipseKind } from '../../types/astro';
import { DEFAULT_CALC_SETTINGS, formatDegree } from './constants';
import { getPlanetLongitude } from './ephemeris';

function mapSolarKind(kind: Astronomy.EclipseKind): EclipseKind {
  if (kind === Astronomy.EclipseKind.Total) return 'solar_total';
  if (kind === Astronomy.EclipseKind.Annular) return 'solar_annular';
  return 'solar_partial';
}

function mapLunarKind(kind: Astronomy.EclipseKind): EclipseKind {
  if (kind === Astronomy.EclipseKind.Total) return 'lunar_total';
  if (kind === Astronomy.EclipseKind.Partial) return 'lunar_partial';
  return 'lunar_penumbral';
}

export function eclipseKindLabel(kind: EclipseKind): string {
  switch (kind) {
    case 'solar_total':
      return 'Total Solar Eclipse';
    case 'solar_annular':
      return 'Annular Solar Eclipse';
    case 'solar_partial':
      return 'Partial Solar Eclipse';
    case 'lunar_total':
      return 'Total Lunar Eclipse';
    case 'lunar_partial':
      return 'Partial Lunar Eclipse';
    case 'lunar_penumbral':
      return 'Penumbral Lunar Eclipse';
  }
}

export function eclipseShortBadge(kind: EclipseKind): string {
  switch (kind) {
    case 'solar_total':
      return 'Total Solar';
    case 'solar_annular':
      return 'Annular Solar';
    case 'solar_partial':
      return 'Partial Solar';
    case 'lunar_total':
      return 'Total Lunar';
    case 'lunar_partial':
      return 'Partial Lunar';
    case 'lunar_penumbral':
      return 'Penumbral Lunar';
  }
}

/**
 * Finds all Solar and Lunar eclipses between startUtc and endUtc,
 * returning exact zodiac-adjusted ecliptic degrees and nodal axis.
 */
export function scanEclipses(
  startUtc: Date,
  endUtc: Date,
  settings: CalcSettings = DEFAULT_CALC_SETTINGS
): EclipseEvent[] {
  const results: EclipseEvent[] = [];

  // Solar eclipses
  let solar = Astronomy.SearchGlobalSolarEclipse(startUtc);
  let safety = 0;
  while (solar && solar.peak.date <= endUtc && safety < 40) {
    safety++;
    const peakDate = solar.peak.date;
    if (peakDate >= startUtc) {
      const kind = mapSolarKind(solar.kind);
      const degree = getPlanetLongitude('sun', peakDate, settings);
      const northNodeDegree = getPlanetLongitude('northNode', peakDate, settings);
      const isoDay = peakDate.toISOString().slice(0, 10);
      results.push({
        id: `ec-sol-${isoDay}`,
        kind,
        isSolar: true,
        peakUtc: peakDate,
        degree,
        northNodeDegree,
        obscuration: solar.obscuration ?? 0,
        label: `${eclipseKindLabel(kind)} · ${formatDegree(degree)}`,
      });
    }
    solar = Astronomy.NextGlobalSolarEclipse(solar.peak);
  }

  // Lunar eclipses
  let lunar = Astronomy.SearchLunarEclipse(startUtc);
  safety = 0;
  while (lunar && lunar.peak.date <= endUtc && safety < 40) {
    safety++;
    const peakDate = lunar.peak.date;
    if (peakDate >= startUtc) {
      const kind = mapLunarKind(lunar.kind);
      const degree = getPlanetLongitude('moon', peakDate, settings);
      const northNodeDegree = getPlanetLongitude('northNode', peakDate, settings);
      const isoDay = peakDate.toISOString().slice(0, 10);
      results.push({
        id: `ec-lun-${isoDay}`,
        kind,
        isSolar: false,
        peakUtc: peakDate,
        degree,
        northNodeDegree,
        obscuration: lunar.obscuration ?? 0,
        label: `${eclipseKindLabel(kind)} · ${formatDegree(degree)}`,
      });
    }
    lunar = Astronomy.NextLunarEclipse(lunar.peak);
  }

  results.sort((a, b) => a.peakUtc.getTime() - b.peakUtc.getTime());
  return results;
}
