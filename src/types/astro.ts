export type PlanetId =
  | 'sun'
  | 'moon'
  | 'mercury'
  | 'venus'
  | 'mars'
  | 'jupiter'
  | 'saturn'
  | 'uranus'
  | 'neptune'
  | 'pluto'
  | 'chiron'
  | 'northNode'
  | 'southNode';

export type AngleId = 'asc' | 'mc' | 'dsc' | 'ic';

export type BodyId = PlanetId | AngleId;

export type BirthTimeCertainty = 'exact' | 'rounded_5m' | 'approx' | 'unknown';

export type RoddenRating = 'AA' | 'A' | 'B' | 'C' | 'DD' | 'X' | '';

export type ZodiacSystem = 'tropical' | 'sidereal';
export type AyanamshaId = 'lahiri' | 'fagan_bradley' | 'raman';
export type NodeMode = 'true' | 'mean';
export type HouseSystem = 'placidus' | 'koch' | 'equal' | 'whole_sign';

export interface CalcSettings {
  zodiac: ZodiacSystem;
  ayanamsha: AyanamshaId;
  nodeMode: NodeMode;
  houseSystem: HouseSystem;
}

export type OrbPresetId = 'razor' | 'standard' | 'research' | 'custom';

export interface OrbConfig {
  quincunx: number;       // Yod quincunx / apex trigger
  sextileBase: number;    // Yod sextile base
  hardAspect: number;     // T-Square / Grand Cross (90/180/0)
  grandTrine: number;     // Grand Trine (120)
  eclipse: number;        // Eclipse to natal/progressed point
  station: number;        // Outer planet station to sensitive point
  eclipseEcho: number;    // Mars/Sun/Station to latent eclipse degree
}

export interface ChartRecord {
  id: string;
  name: string;
  birthDate: string;          // YYYY-MM-DD (local date)
  birthTime: string;          // HH:mm (24h local wall time, empty if unknown)
  certainty: BirthTimeCertainty;
  roddenRating?: RoddenRating;
  city: string;
  country?: string;
  latitude: number;
  longitude: number;
  timezone: string;           // IANA timezone e.g. 'America/New_York' or 'UTC+02:00'
  utcIso?: string;            // Resolved UTC ISO timestamp
  tags: string[];
  notes?: string;
  createdAt: number;
  updatedAt: number;
}

export interface NatalBodyPosition {
  id: BodyId;
  longitude: number;          // 0..360
  speed: number;              // deg/day (0 for angles)
  retrograde: boolean;
  signIndex: number;          // 0..11
  degreeInSign: number;       // 0..30
  house: number;              // 1..12
  rulesHouses: number[];      // Whole-sign/traditional houses ruled by this planet
}

export interface NatalChartData {
  chart: ChartRecord;
  utcDate: Date;
  settings: CalcSettings;
  bodies: Record<BodyId, NatalBodyPosition>;
  houseCusps: number[];       // 12 cusps (0..360)
  ascSignIndex: number;
  chartRuler: PlanetId;       // Traditional ruler of ASC sign (or Sun sign if unknown time)
  natalPatterns: NatalPattern[];
}

export type PatternKind =
  | 'yod'
  | 'boomerang'
  | 't_square'
  | 'grand_cross'
  | 'grand_trine';

export interface NatalPattern {
  id: string;
  kind: PatternKind;
  label: string;
  members: BodyId[];
  apex?: BodyId;
  base?: [BodyId, BodyId];
  releaseDegree?: number;     // Opposite Yod apex, or empty leg of T-Square
  releaseSignIndex?: number;
  occupiedRelease?: BodyId;   // If natal planet occupies Yod release -> Boomerang
  maxOrb: number;
  compositeTightness: number; // 0..1 (1 = exact)
  uncertain: boolean;
}

export type SensitivePointKind =
  | 'natal_planet'
  | 'angle'
  | 'pattern_apex'
  | 'release_point'
  | 'eclipse_echo'
  | 'progressed_point';

export interface SensitivePoint {
  id: string;
  label: string;
  degree: number;             // 0..360
  aspectSet: number[];        // e.g. [0, 180] or [0, 90, 180]
  orb: number;
  sourceSetupId: string;
  kind: SensitivePointKind;
  bodyId?: BodyId;
  patternKind?: PatternKind;
  weight: number;             // 1..10
  uncertain: boolean;
}

export type EclipseKind =
  | 'solar_total'
  | 'solar_annular'
  | 'solar_partial'
  | 'lunar_total'
  | 'lunar_partial'
  | 'lunar_penumbral';

export interface EclipseEvent {
  id: string;
  kind: EclipseKind;
  isSolar: boolean;
  peakUtc: Date;
  degree: number;             // Sun lon for solar, Moon lon for lunar
  northNodeDegree: number;
  obscuration: number;
  label: string;
}

export type SetupBandKind =
  | 'natal_pattern'
  | 'eclipse_echo'
  | 'transit_setup'
  | 'progressed_setup'
  | 'station_arc'
  | 'transit_conjunction'
  | 'outer_hard_transit';

export interface SetupBand {
  id: string;
  kind: SetupBandKind;
  title: string;
  subtitle: string;
  patternKind?: PatternKind;
  eclipseKind?: EclipseKind;
  startUtc: Date;
  endUtc: Date;
  sensitiveDegree?: number;
  releaseDegree?: number;
  involvedBodies: BodyId[];
  weight: number;
  uncertain: boolean;
}

export type TriggerCategory =
  | 'pattern_completion'
  | 'release_activation'
  | 'apex_activation'
  | 'eclipse_hit'
  | 'eclipse_echo_trigger'
  | 'outer_station'
  | 'transit_conjunction'
  | 'outer_hard_transit';

export interface TriggerPin {
  id: string;                 // Deterministic key for starring & personal notes
  bandId: string;
  category: TriggerCategory;
  patternKind?: PatternKind;
  eclipseKind?: EclipseKind;
  headline: string;           // Concise structural formula, zero fluff
  shortLabel: string;
  triggerBody: PlanetId | 'eclipse';
  targetBody?: BodyId;
  aspectDeg: number;
  aspectName: string;
  triggerDegree: number;
  targetDegree: number;
  releaseDegree?: number;
  startUtc: Date;             // Enters orb (applying)
  exactUtc: Date;             // Tightest orb / exact peak
  endUtc: Date;               // Leaves orb (separating)
  tightestOrb: number;        // Degrees (e.g. 0.13)
  compositeOrb?: number;      // Average/worst orb across multi-leg pattern
  isRetrograde: boolean;
  isStation?: 'rx' | 'direct';
  passGroupId?: string;
  passIndex?: number;         // 1, 2, 3
  passTotal?: number;         // 3
  weight: number;             // 1..10
  uncertain: boolean;
  houseContext: string;       // e.g. "10th house · Rules 4th/11th"
  involvedBodies: BodyId[];   // Used for target & Time Lord filtering
  isFastMoonOnly: boolean;
  legDetails: string[];       // Structural orb breakdown per leg
}

export interface PassGroup {
  id: string;
  bandId: string;
  pinIds: string[];
  startUtc: Date;
  endUtc: Date;
  label: string;
}

export interface HotspotBucket {
  startUtc: Date;
  endUtc: Date;
  score: number;              // Weighted convergence score
  pinCount: number;
  pinIds: string[];
}

export interface ProfectionInfo {
  year: number;
  primaryLord: PlanetId;
  primaryHouse: number;
  primarySignIndex: number;
  secondaryLord?: PlanetId;   // If birthday occurs within the viewed year
  secondaryHouse?: number;
  secondarySignIndex?: number;
  transitionDate?: Date;
  activeLords: PlanetId[];
}

export interface TimelineResult {
  natal: NatalChartData;
  year: number;
  rangeStart: Date;
  rangeEnd: Date;
  profection: ProfectionInfo;
  sensitivePoints: SensitivePoint[];
  bands: SetupBand[];
  pins: TriggerPin[];
  passGroups: PassGroup[];
  hotspots: HotspotBucket[];
  eclipsesInRange: EclipseEvent[];
}

export type ZoomLevel = 'year' | 'quarter' | 'month';

export interface FilterState {
  zoom: ZoomLevel;
  quarter: number;            // 0..3 when zoom === 'quarter'
  month: number;              // 0..11 when zoom === 'month'
  orbPreset: OrbPresetId;
  orbs: OrbConfig;
  targetMode: 'all' | 'luminaries_angles';
  includeTransitingMoon: boolean;
  minWeight: number;          // 1..8
  onlyTimeLord: boolean;
  includeGrandTrine: boolean;
  includeProgressions: boolean;
  includeEclipses: boolean;
  includeStations: boolean;
  includeTransitConjunctions: boolean;
  includeOuterHardTransits: boolean;
  includeChiron: boolean;
  hideUncertain: boolean;
  soloBandId: string | null;
  mutedBandIds: string[];
}

export interface EventAnnotation {
  id: string;                 // `${chartId}::${pinId}`
  chartId: string;
  pinId: string;
  starred: boolean;
  note: string;
  updatedAt: number;
}
