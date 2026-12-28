import type {
  BodyId,
  NatalChartData,
  NatalPattern,
  OrbConfig,
  SensitivePoint,
} from '../../types/astro';
import {
  BODY_META,
  CORE_NATAL_BODIES,
  aspectOrb,
  formatDegree,
  normalizeDeg,
  ordinalHouse,
  signedAngleDiff,
} from './constants';

export interface TwoBodyAnchor {
  id: string;
  kind: 'sextile_yod_base' | 'opposition_tsq_base' | 'square_tsq_base' | 'trine_gt_base';
  bodyA: BodyId;
  bodyB: BodyId;
  baseOrb: number;
  completionDegrees: { degree: number; role: string; patternKind: 'yod' | 't_square' | 'grand_trine' }[];
  uncertain: boolean;
}

/**
 * Short-arc midpoint between two ecliptic longitudes (0..360).
 */
export function shortMidpoint(lonA: number, lonB: number): number {
  const diff = signedAngleDiff(lonB, lonA);
  return normalizeDeg(lonA + diff / 2);
}

function isBodyUncertain(body: BodyId, chartCertainty: NatalChartData['chart']['certainty']): boolean {
  if (chartCertainty === 'exact' || chartCertainty === 'rounded_5m') return false;
  if (BODY_META[body].isAngle) return true;
  if (body === 'moon' && chartCertainty === 'unknown') return true;
  return false;
}

/**
 * Formats concise structural house/rulership context for a natal body (zero prose).
 */
export function describeBodyContext(natal: NatalChartData, bodyId: BodyId): string {
  const pos = natal.bodies[bodyId];
  if (!pos) return '';
  const parts: string[] = [];
  if (natal.chart.certainty !== 'unknown' && pos.house > 0) {
    parts.push(`${ordinalHouse(pos.house)} house`);
  }
  if (pos.rulesHouses.length > 0) {
    parts.push(`Rules ${pos.rulesHouses.map(ordinalHouse).join('/')}`);
  }
  if (bodyId === natal.chartRuler && natal.chart.certainty !== 'unknown') {
    parts.push('Chart Ruler');
  }
  return parts.join(' · ');
}

/**
 * Active natal bodies available for pattern detection (hides angles when birth time is unknown).
 */
export function getActiveNatalBodies(natal: NatalChartData): BodyId[] {
  if (natal.chart.certainty === 'unknown') {
    return CORE_NATAL_BODIES.filter((b) => !BODY_META[b].isAngle);
  }
  return CORE_NATAL_BODIES;
}

/**
 * Detects natal Yods (and Boomerangs when release point is occupied),
 * T-Squares (with empty leg), Grand Crosses, and optional Grand Trines.
 */
export function detectNatalPatterns(
  natal: NatalChartData,
  orbs: OrbConfig,
  includeGrandTrine: boolean
): NatalPattern[] {
  const bodies = getActiveNatalBodies(natal);
  const patterns: NatalPattern[] = [];
  const certainty = natal.chart.certainty;

  // 1. Natal Yods (and Boomerangs)
  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      const a = bodies[i];
      const b = bodies[j];
      const lonA = natal.bodies[a].longitude;
      const lonB = natal.bodies[b].longitude;
      const sextileOrb = aspectOrb(lonA, lonB, 60);
      if (sextileOrb > orbs.sextileBase) continue;

      for (let k = 0; k < bodies.length; k++) {
        if (k === i || k === j) continue;
        const apex = bodies[k];
        const lonApex = natal.bodies[apex].longitude;
        const q1 = aspectOrb(lonApex, lonA, 150);
        const q2 = aspectOrb(lonApex, lonB, 150);
        if (q1 <= orbs.quincunx && q2 <= orbs.quincunx) {
          const releaseDeg = normalizeDeg(lonApex + 180);
          // Check if another natal body occupies the release point -> Boomerang
          let occupiedRelease: BodyId | undefined;
          let bestRelOrb = orbs.quincunx + 0.5;
          for (const candidate of bodies) {
            if (candidate === a || candidate === b || candidate === apex) continue;
            const rOrb = aspectOrb(natal.bodies[candidate].longitude, releaseDeg, 0);
            if (rOrb <= bestRelOrb) {
              bestRelOrb = rOrb;
              occupiedRelease = candidate;
            }
          }

          const maxOrb = Math.max(sextileOrb, q1, q2);
          const normTight = 1 - Math.min(1, (q1 + q2) / (2 * Math.max(0.5, orbs.quincunx)));
          const isBoomerang = Boolean(occupiedRelease);
          const members: BodyId[] = occupiedRelease ? [a, b, apex, occupiedRelease] : [a, b, apex];
          const id = `${isBoomerang ? 'boomerang' : 'yod'}-${[a, b].sort().join('_')}-${apex}`;
          const label = isBoomerang
            ? `Natal Boomerang · ${BODY_META[a].abbr}–${BODY_META[b].abbr} → ${BODY_META[apex].abbr} / ${BODY_META[occupiedRelease!].abbr}`
            : `Natal Yod · ${BODY_META[a].abbr}–${BODY_META[b].abbr} → ${BODY_META[apex].abbr}`;

          patterns.push({
            id,
            kind: isBoomerang ? 'boomerang' : 'yod',
            label,
            members,
            apex,
            base: [a, b],
            releaseDegree: releaseDeg,
            releaseSignIndex: Math.floor(releaseDeg / 30),
            occupiedRelease,
            maxOrb,
            compositeTightness: normTight,
            uncertain: members.some((m) => isBodyUncertain(m, certainty)),
          });
        }
      }
    }
  }

  // 2. Natal Grand Crosses (check before T-Squares to avoid double-listing identical 4-body sets)
  const grandCrossSets = new Set<string>();
  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      const a = bodies[i];
      const b = bodies[j];
      const opp1 = aspectOrb(natal.bodies[a].longitude, natal.bodies[b].longitude, 180);
      if (opp1 > orbs.hardAspect) continue;

      for (let k = i + 1; k < bodies.length; k++) {
        if (k === j) continue;
        for (let l = k + 1; l < bodies.length; l++) {
          if (l === j) continue;
          const c = bodies[k];
          const d = bodies[l];
          const opp2 = aspectOrb(natal.bodies[c].longitude, natal.bodies[d].longitude, 180);
          if (opp2 > orbs.hardAspect) continue;

          const sq1 = aspectOrb(natal.bodies[a].longitude, natal.bodies[c].longitude, 90);
          const sq2 = aspectOrb(natal.bodies[a].longitude, natal.bodies[d].longitude, 90);
          const sq3 = aspectOrb(natal.bodies[b].longitude, natal.bodies[c].longitude, 90);
          const sq4 = aspectOrb(natal.bodies[b].longitude, natal.bodies[d].longitude, 90);

          if (
            sq1 <= orbs.hardAspect &&
            sq2 <= orbs.hardAspect &&
            sq3 <= orbs.hardAspect &&
            sq4 <= orbs.hardAspect
          ) {
            const members: BodyId[] = [a, b, c, d].sort() as BodyId[];
            const key = members.join('_');
            if (grandCrossSets.has(key)) continue;
            grandCrossSets.add(key);

            const maxOrb = Math.max(opp1, opp2, sq1, sq2, sq3, sq4);
            const avgOrb = (opp1 + opp2 + sq1 + sq2 + sq3 + sq4) / 6;
            patterns.push({
              id: `grand_cross-${key}`,
              kind: 'grand_cross',
              label: `Natal Grand Cross · ${members.map((m) => BODY_META[m].abbr).join('–')}`,
              members,
              maxOrb,
              compositeTightness: 1 - Math.min(1, avgOrb / Math.max(0.5, orbs.hardAspect)),
              uncertain: members.some((m) => isBodyUncertain(m, certainty)),
            });
          }
        }
      }
    }
  }

  // 3. Natal T-Squares (with explicit Empty-Leg release point)
  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      const a = bodies[i];
      const b = bodies[j];
      const opp = aspectOrb(natal.bodies[a].longitude, natal.bodies[b].longitude, 180);
      if (opp > orbs.hardAspect) continue;

      for (let k = 0; k < bodies.length; k++) {
        if (k === i || k === j) continue;
        const apex = bodies[k];
        const sq1 = aspectOrb(natal.bodies[apex].longitude, natal.bodies[a].longitude, 90);
        const sq2 = aspectOrb(natal.bodies[apex].longitude, natal.bodies[b].longitude, 90);
        if (sq1 <= orbs.hardAspect && sq2 <= orbs.hardAspect) {
          // Skip if already part of a Grand Cross
          const triple = [a, b, apex];
          const inGC = Array.from(grandCrossSets).some((gcKey) =>
            triple.every((m) => gcKey.split('_').includes(m))
          );
          if (inGC) continue;

          const emptyLeg = normalizeDeg(natal.bodies[apex].longitude + 180);
          const maxOrb = Math.max(opp, sq1, sq2);
          const avgOrb = (opp + sq1 + sq2) / 3;
          patterns.push({
            id: `t_square-${[a, b].sort().join('_')}-${apex}`,
            kind: 't_square',
            label: `Natal T-Square · ${BODY_META[a].abbr}☍${BODY_META[b].abbr} → ${BODY_META[apex].abbr}`,
            members: [a, b, apex],
            apex,
            base: [a, b],
            releaseDegree: emptyLeg,
            releaseSignIndex: Math.floor(emptyLeg / 30),
            maxOrb,
            compositeTightness: 1 - Math.min(1, avgOrb / Math.max(0.5, orbs.hardAspect)),
            uncertain: triple.some((m) => isBodyUncertain(m, certainty)),
          });
        }
      }
    }
  }

  // 4. Optional Natal Grand Trines (off by default)
  if (includeGrandTrine) {
    const gtSeen = new Set<string>();
    for (let i = 0; i < bodies.length; i++) {
      for (let j = i + 1; j < bodies.length; j++) {
        const a = bodies[i];
        const b = bodies[j];
        const tr1 = aspectOrb(natal.bodies[a].longitude, natal.bodies[b].longitude, 120);
        if (tr1 > orbs.grandTrine) continue;
        for (let k = j + 1; k < bodies.length; k++) {
          const c = bodies[k];
          const tr2 = aspectOrb(natal.bodies[a].longitude, natal.bodies[c].longitude, 120);
          const tr3 = aspectOrb(natal.bodies[b].longitude, natal.bodies[c].longitude, 120);
          if (tr2 <= orbs.grandTrine && tr3 <= orbs.grandTrine) {
            const members: BodyId[] = [a, b, c].sort() as BodyId[];
            const key = members.join('_');
            if (gtSeen.has(key)) continue;
            gtSeen.add(key);
            const maxOrb = Math.max(tr1, tr2, tr3);
            patterns.push({
              id: `grand_trine-${key}`,
              kind: 'grand_trine',
              label: `Natal Grand Trine · ${members.map((m) => BODY_META[m].abbr).join('△')}`,
              members,
              maxOrb,
              compositeTightness: 1 - Math.min(1, (tr1 + tr2 + tr3) / (3 * Math.max(0.5, orbs.grandTrine))),
              uncertain: members.some((m) => isBodyUncertain(m, certainty)),
            });
          }
        }
      }
    }
  }

  return patterns.sort((a, b) => b.compositeTightness - a.compositeTightness);
}

/**
 * Finds 2-body natal anchors (sextiles, oppositions, tight squares, optional trines)
 * that a single transiting planet can temporarily lock into a Yod, T-Square, or Grand Trine.
 */
export function detectNatalTwoBodyAnchors(
  natal: NatalChartData,
  orbs: OrbConfig,
  includeGrandTrine: boolean
): TwoBodyAnchor[] {
  const bodies = getActiveNatalBodies(natal);
  const anchors: TwoBodyAnchor[] = [];
  const certainty = natal.chart.certainty;

  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      const a = bodies[i];
      const b = bodies[j];
      // Skip ASC-DSC / MC-IC trivial oppositions
      if ((a === 'asc' && b === 'dsc') || (a === 'mc' && b === 'ic')) continue;
      // Avoid outer-to-outer generational anchors unless at least one personal body/angle or tight orb
      const bothOuter = BODY_META[a].isOuter && BODY_META[b].isOuter;

      const lonA = natal.bodies[a].longitude;
      const lonB = natal.bodies[b].longitude;
      const uncertain = isBodyUncertain(a, certainty) || isBodyUncertain(b, certainty);

      // Natal Sextile -> Yod completion anchor
      const sextOrb = aspectOrb(lonA, lonB, 60);
      if (sextOrb <= orbs.sextileBase && (!bothOuter || sextOrb <= 1.5)) {
        const apexDeg = normalizeDeg(shortMidpoint(lonA, lonB) + 180);
        anchors.push({
          id: `anchor-sext-${a}_${b}`,
          kind: 'sextile_yod_base',
          bodyA: a,
          bodyB: b,
          baseOrb: sextOrb,
          completionDegrees: [{ degree: apexDeg, role: 'Yod Apex', patternKind: 'yod' }],
          uncertain,
        });
      }

      // Natal Opposition -> T-Square completion anchor (two apex points at ±90°)
      const oppOrb = aspectOrb(lonA, lonB, 180);
      if (oppOrb <= orbs.hardAspect && (!bothOuter || oppOrb <= 1.25)) {
        const sqA = normalizeDeg(lonA + 90);
        const sqB = normalizeDeg(lonA + 270);
        anchors.push({
          id: `anchor-opp-${a}_${b}`,
          kind: 'opposition_tsq_base',
          bodyA: a,
          bodyB: b,
          baseOrb: oppOrb,
          completionDegrees: [
            { degree: sqA, role: 'T-Square Apex', patternKind: 't_square' },
            { degree: sqB, role: 'T-Square Apex', patternKind: 't_square' },
          ],
          uncertain,
        });
      }

      // Natal Tight Square -> T-Square completion anchor (opposing either leg)
      const sqOrb = aspectOrb(lonA, lonB, 90);
      if (sqOrb <= Math.min(orbs.hardAspect, 1.75) && !bothOuter) {
        anchors.push({
          id: `anchor-sq-${a}_${b}`,
          kind: 'square_tsq_base',
          bodyA: a,
          bodyB: b,
          baseOrb: sqOrb,
          completionDegrees: [
            { degree: normalizeDeg(lonA + 180), role: `T-Square (Apex: ${BODY_META[b].abbr})`, patternKind: 't_square' },
            { degree: normalizeDeg(lonB + 180), role: `T-Square (Apex: ${BODY_META[a].abbr})`, patternKind: 't_square' },
          ],
          uncertain,
        });
      }

      // Optional Natal Trine -> Grand Trine completion anchor
      if (includeGrandTrine) {
        const trOrb = aspectOrb(lonA, lonB, 120);
        if (trOrb <= orbs.grandTrine && !bothOuter) {
          const thirdLeg = normalizeDeg(shortMidpoint(lonA, lonB) + 180);
          anchors.push({
            id: `anchor-trine-${a}_${b}`,
            kind: 'trine_gt_base',
            bodyA: a,
            bodyB: b,
            baseOrb: trOrb,
            completionDegrees: [{ degree: thirdLeg, role: 'Grand Trine 3rd Leg', patternKind: 'grand_trine' }],
            uncertain,
          });
        }
      }
    }
  }

  return anchors;
}

/**
 * Compiles the unified SensitivePoint[] target table from natal planets, angles,
 * detected natal pattern apexes & empty-leg release points.
 */
export function compileBaseSensitivePoints(
  natal: NatalChartData,
  natalPatterns: NatalPattern[],
  orbs: OrbConfig,
  includeChiron = false
): SensitivePoint[] {
  const points: SensitivePoint[] = [];
  const bodies = getActiveNatalBodies(natal);
  const certainty = natal.chart.certainty;

  for (const bodyId of bodies) {
    const pos = natal.bodies[bodyId];
    const meta = BODY_META[bodyId];
    const weight =
      meta.isLuminary || meta.isAngle
        ? 9
        : bodyId === natal.chartRuler
          ? 8
          : meta.isPersonal
            ? 6
            : 5;

    points.push({
      id: `sp-natal-${bodyId}`,
      label: `Natal ${meta.name} (${formatDegree(pos.longitude)})`,
      degree: pos.longitude,
      aspectSet: [0, 90, 180],
      orb: orbs.eclipse,
      sourceSetupId: `natal-${bodyId}`,
      kind: meta.isAngle ? 'angle' : 'natal_planet',
      bodyId,
      weight,
      uncertain: isBodyUncertain(bodyId, certainty),
    });
  }

  // Always include Natal Nodal Axis (single 180° axis target for eclipses & outer stations)
  const nnPos = natal.bodies.northNode;
  if (nnPos) {
    points.push({
      id: 'sp-natal-northNode',
      label: `Natal Nodal Axis (${formatDegree(nnPos.longitude)})`,
      degree: nnPos.longitude,
      aspectSet: [0, 90, 180],
      orb: orbs.eclipse,
      sourceSetupId: 'natal-northNode',
      kind: 'natal_planet',
      bodyId: 'northNode',
      weight: 8,
      uncertain: false,
    });
  }

  // Opt-in Natal Chiron target
  if (includeChiron && natal.bodies.chiron) {
    const chiPos = natal.bodies.chiron;
    points.push({
      id: 'sp-natal-chiron',
      label: `Natal Chiron (${formatDegree(chiPos.longitude)})`,
      degree: chiPos.longitude,
      aspectSet: [0, 90, 180],
      orb: orbs.eclipse,
      sourceSetupId: 'natal-chiron',
      kind: 'natal_planet',
      bodyId: 'chiron',
      weight: 7,
      uncertain: false,
    });
  }

  for (const pat of natalPatterns) {
    if (pat.apex) {
      const apexPos = natal.bodies[pat.apex];
      points.push({
        id: `sp-apex-${pat.id}`,
        label: `${pat.label} Apex (${formatDegree(apexPos.longitude)})`,
        degree: apexPos.longitude,
        aspectSet: [0],
        orb: pat.kind === 'yod' || pat.kind === 'boomerang' ? orbs.quincunx : orbs.hardAspect,
        sourceSetupId: pat.id,
        kind: 'pattern_apex',
        bodyId: pat.apex,
        patternKind: pat.kind,
        weight: 9,
        uncertain: pat.uncertain,
      });
    }

    if (pat.releaseDegree !== undefined) {
      points.push({
        id: `sp-release-${pat.id}`,
        label: `${pat.kind === 't_square' ? 'Empty Leg' : 'Boomerang Release'} · ${formatDegree(pat.releaseDegree)}`,
        degree: pat.releaseDegree,
        aspectSet: [0],
        orb: pat.kind === 't_square' ? orbs.hardAspect : orbs.quincunx,
        sourceSetupId: pat.id,
        kind: 'release_point',
        bodyId: pat.occupiedRelease ?? pat.apex,
        patternKind: pat.kind,
        weight: 10,
        uncertain: pat.uncertain,
      });
    }
  }

  return points;
}
