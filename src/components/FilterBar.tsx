import {
  ChevronLeft,
  ChevronRight,
  Compass,
  Crown,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import type {
  AyanamshaId,
  CalcSettings,
  FilterState,
  OrbConfig,
  ProfectionInfo,
} from '../types/astro';
import { AYANAMSHA_J2000, BODY_META, SIGNS, ordinalHouse } from '../lib/astro/constants';

interface FilterBarProps {
  year: number;
  onYearChange: (y: number) => void;
  filters: FilterState;
  onFiltersChange: (patch: Partial<FilterState>) => void;
  onOrbOverride: (key: keyof OrbConfig, value: number) => void;
  calcSettings: CalcSettings;
  onCalcSettingsChange: (patch: Partial<CalcSettings>) => void;
  profection: ProfectionInfo;
  showAdvanced: boolean;
  onToggleAdvanced: () => void;
  isUncertainChart: boolean;
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function FilterBar({
  year,
  onYearChange,
  filters,
  onFiltersChange,
  onOrbOverride,
  calcSettings,
  onCalcSettingsChange,
  profection,
  showAdvanced,
  onToggleAdvanced,
  isUncertainChart,
}: FilterBarProps) {
  const primaryLordMeta = BODY_META[profection.primaryLord];
  const secondaryLordMeta = profection.secondaryLord ? BODY_META[profection.secondaryLord] : null;
  const shiftDateStr = profection.transitionDate
    ? `${MONTH_NAMES[profection.transitionDate.getUTCMonth()]} ${profection.transitionDate.getUTCDate()}`
    : '';

  const timeLordLabel = secondaryLordMeta
    ? `${primaryLordMeta.abbr} / ${secondaryLordMeta.abbr} (${shiftDateStr})`
    : `${primaryLordMeta.abbr} · ${ordinalHouse(profection.primaryHouse)} ${SIGNS[profection.primarySignIndex].abbr}`;

  return (
    <section className="filter-bar no-print" aria-label="Signal-to-noise filters and calculation settings">
      <div className="filter-row">
        {/* Unified Time Period & Zoom Navigation */}
        <div className="filter-group">
          <span className="filter-label">Period</span>
          <div className="year-stepper" aria-label="Select year">
            <button
              id="prev-year-btn"
              type="button"
              onClick={() => onYearChange(year - 1)}
              title="Previous year"
            >
              <ChevronLeft size={14} />
            </button>
            <span className="year-stepper-val">{year}</span>
            <button
              id="next-year-btn"
              type="button"
              onClick={() => onYearChange(year + 1)}
              title="Next year"
            >
              <ChevronRight size={14} />
            </button>
          </div>

          <div className="segmented">
            {(['year', 'quarter', 'month'] as const).map((z) => (
              <button
                key={z}
                id={`zoom-${z}`}
                type="button"
                className={filters.zoom === z ? 'active' : ''}
                onClick={() => onFiltersChange({ zoom: z })}
              >
                {z.charAt(0).toUpperCase() + z.slice(1)}
              </button>
            ))}
          </div>

          {filters.zoom === 'quarter' && (
            <div className="segmented">
              {[0, 1, 2, 3].map((q) => (
                <button
                  key={q}
                  type="button"
                  className={filters.quarter === q ? 'active' : ''}
                  onClick={() => onFiltersChange({ quarter: q })}
                >
                  Q{q + 1}
                </button>
              ))}
            </div>
          )}

          {filters.zoom === 'month' && (
            <select
              id="month-selector"
              className="select"
              style={{ padding: '3px 8px', fontSize: '12px' }}
              value={filters.month}
              onChange={(e) => onFiltersChange({ month: Number(e.target.value) })}
              aria-label="Select month"
            >
              {MONTH_NAMES.map((m, idx) => (
                <option key={m} value={idx}>
                  {m}
                </option>
              ))}
            </select>
          )}
        </div>

        <span className="filter-divider" />

        {/* Targets Filter (distinct from Triggers!) */}
        <div className="filter-group">
          <span className="filter-label">Targets</span>
          <div className="segmented">
            <button
              id="target-all-btn"
              type="button"
              className={filters.targetMode === 'all' ? 'active' : ''}
              onClick={() => onFiltersChange({ targetMode: 'all' })}
            >
              All Natal
            </button>
            <button
              id="target-lum-btn"
              type="button"
              className={filters.targetMode === 'luminaries_angles' ? 'active' : ''}
              onClick={() => onFiltersChange({ targetMode: 'luminaries_angles' })}
              title="Only Sun, Natal Moon, ASC, MC, and Chart Ruler"
            >
              Sun/Moon/Angles/Ruler
            </button>
          </div>
        </div>

        <span className="filter-divider" />

        {/* Triggers Filter */}
        <div className="filter-group">
          <span className="filter-label">Triggers</span>
          <div className="segmented">
            {[
              {
                label: 'All',
                w: 1,
                tip: 'Show all triggering planets, including brief Mercury and Venus completions',
              },
              {
                label: 'Sun/Mars+',
                w: 6,
                tip: 'Hide brief Mercury and Venus triggers; keep Sun, Mars, outer planets, stations, and eclipses',
              },
              {
                label: 'Heavy only',
                w: 9,
                tip: 'Show only the heaviest events: eclipses, outer stations, release points, transit-to-transit conjunctions, and outer hard transits',
              },
            ].map((opt) => (
              <button
                key={opt.label}
                type="button"
                className={filters.minWeight === opt.w ? 'active' : ''}
                onClick={() => onFiltersChange({ minWeight: opt.w })}
                title={opt.tip}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            id="toggle-transiting-moon"
            type="button"
            className={`btn-pill-toggle ${filters.includeTransitingMoon ? 'active' : ''}`}
            onClick={() =>
              onFiltersChange({ includeTransitingMoon: !filters.includeTransitingMoon })
            }
            title="Show fast Transiting Moon triggers (best used in Month zoom; Natal Moon targets stay visible regardless)"
          >
            ☽ Transit Moon
          </button>
        </div>

        <span className="filter-divider" />

        {/* Annual Profection Active Time Lord */}
        <button
          id="toggle-time-lord"
          type="button"
          className={`btn-pill-toggle ${filters.onlyTimeLord ? 'active-solar' : ''}`}
          onClick={() => onFiltersChange({ onlyTimeLord: !filters.onlyTimeLord })}
          title={`Annual Profection Lord of the Year (${timeLordLabel}). Click to filter timeline to configurations involving your active Time Lord.`}
        >
          <Crown size={12} />
          <span>Time Lord: {timeLordLabel}</span>
        </button>

        {/* Pattern & Layer Toggles */}
        <button
          id="toggle-transit-conjunctions"
          type="button"
          className={`btn-pill-toggle ${filters.includeTransitConjunctions ? 'active' : ''}`}
          onClick={() =>
            onFiltersChange({ includeTransitConjunctions: !filters.includeTransitConjunctions })
          }
          title="Transiting planetary conjunctions (e.g. Mars ☌ Uranus, Saturn ☌ Neptune) landing in tight hard aspect to a natal point"
        >
          Transit-to-transit conjunctions
        </button>

        <button
          id="toggle-outer-hard-transits"
          type="button"
          className={`btn-pill-toggle ${filters.includeOuterHardTransits ? 'active' : ''}`}
          onClick={() =>
            onFiltersChange({ includeOuterHardTransits: !filters.includeOuterHardTransits })
          }
          title="Saturn, Uranus, Neptune, or Pluto in exact conjunction/square/opposition to personal planets, angles, or Chart Ruler (narrow with Targets toggle)"
        >
          Outer hard transits
        </button>

        <button
          type="button"
          className={`btn-pill-toggle ${filters.includeEclipses ? 'active' : ''}`}
          onClick={() => onFiltersChange({ includeEclipses: !filters.includeEclipses })}
        >
          Eclipses
        </button>

        <button
          type="button"
          className={`btn-pill-toggle ${filters.includeStations ? 'active' : ''}`}
          onClick={() => onFiltersChange({ includeStations: !filters.includeStations })}
        >
          Stations
        </button>

        <button
          type="button"
          className={`btn-pill-toggle ${filters.includeProgressions ? 'active' : ''}`}
          onClick={() => onFiltersChange({ includeProgressions: !filters.includeProgressions })}
          title="Add slow Secondary Progressed aspects as Layer 1 context bands"
        >
          Progressions
        </button>

        <button
          type="button"
          className={`btn-pill-toggle ${filters.includeGrandTrine ? 'active' : ''}`}
          onClick={() => onFiltersChange({ includeGrandTrine: !filters.includeGrandTrine })}
          title="Opt-in: include Grand Trines (off by default to keep signal razor sharp)"
        >
          <Sparkles size={11} />
          <span>Grand Trines</span>
        </button>

        <button
          id="toggle-chiron"
          type="button"
          className={`btn-pill-toggle ${filters.includeChiron ? 'active' : ''}`}
          onClick={() => onFiltersChange({ includeChiron: !filters.includeChiron })}
          title="Opt-in: include hits to Natal Chiron (eclipses, outer stations, outer hard transits, transit-to-transit conjunctions) plus Chiron Return & Opposition"
        >
          <span>⚷ Chiron</span>
        </button>

        {isUncertainChart && (
          <button
            type="button"
            className={`btn-pill-toggle ${filters.hideUncertain ? 'active' : ''}`}
            onClick={() => onFiltersChange({ hideUncertain: !filters.hideUncertain })}
            title="Hide angle/Moon-degree triggers affected by approximate or unknown birth time"
          >
            Hide Uncertain
          </button>
        )}

        <button
          id="toggle-advanced-settings"
          type="button"
          className={`btn-pill-toggle ${showAdvanced ? 'active' : ''}`}
          style={{ marginLeft: 'auto' }}
          onClick={onToggleAdvanced}
        >
          <SlidersHorizontal size={12} />
          <span>Orbs &amp; Calc</span>
        </button>
      </div>

      {showAdvanced && (
        <div className="advanced-drawer">
          <div>
            <h3 className="drawer-section-title">
              <Compass size={12} style={{ verticalAlign: '-1px', marginRight: 5 }} />
              Calculation Settings (Exposed)
            </h3>
            <div className="calc-grid">
              <div className="field-stack">
                <label htmlFor="calc-zodiac">Zodiac</label>
                <select
                  id="calc-zodiac"
                  className="select"
                  value={calcSettings.zodiac}
                  onChange={(e) =>
                    onCalcSettingsChange({ zodiac: e.target.value as CalcSettings['zodiac'] })
                  }
                >
                  <option value="tropical">Tropical (default)</option>
                  <option value="sidereal">Sidereal</option>
                </select>
              </div>

              {calcSettings.zodiac === 'sidereal' && (
                <div className="field-stack">
                  <label htmlFor="calc-ayanamsha">Ayanamsha</label>
                  <select
                    id="calc-ayanamsha"
                    className="select"
                    value={calcSettings.ayanamsha}
                    onChange={(e) =>
                      onCalcSettingsChange({ ayanamsha: e.target.value as AyanamshaId })
                    }
                  >
                    {Object.entries(AYANAMSHA_J2000).map(([id, info]) => (
                      <option key={id} value={id}>
                        {info.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="field-stack">
                <label htmlFor="calc-nodes">Lunar Nodes</label>
                <select
                  id="calc-nodes"
                  className="select"
                  value={calcSettings.nodeMode}
                  onChange={(e) =>
                    onCalcSettingsChange({ nodeMode: e.target.value as CalcSettings['nodeMode'] })
                  }
                >
                  <option value="true">True Node (default)</option>
                  <option value="mean">Mean Node</option>
                </select>
              </div>

              <div className="field-stack">
                <label htmlFor="calc-houses">House System</label>
                <select
                  id="calc-houses"
                  className="select"
                  value={calcSettings.houseSystem}
                  onChange={(e) =>
                    onCalcSettingsChange({
                      houseSystem: e.target.value as CalcSettings['houseSystem'],
                    })
                  }
                >
                  <option value="placidus">Placidus (default)</option>
                  <option value="koch">Koch</option>
                  <option value="equal">Equal</option>
                  <option value="whole_sign">Whole Sign</option>
                </select>
              </div>
            </div>
          </div>

          <div>
            <h3 className="drawer-section-title">
              Custom Orb Overrides ({filters.orbPreset === 'custom' ? 'Custom' : filters.orbPreset})
            </h3>
            <div className="orb-sliders-grid">
              {(
                [
                  { key: 'quincunx', label: 'Quincunx / Yod Apex', min: 0.5, max: 3.5 },
                  { key: 'sextileBase', label: 'Yod Sextile Base', min: 1.0, max: 4.5 },
                  { key: 'hardAspect', label: 'T-Sq / Grand Cross', min: 0.5, max: 4.5 },
                  { key: 'eclipse', label: 'Eclipse → Natal', min: 0.5, max: 3.5 },
                  { key: 'station', label: 'Outer Station', min: 0.5, max: 3.0 },
                  { key: 'eclipseEcho', label: 'Eclipse Echo Trigger', min: 0.5, max: 2.5 },
                ] as { key: keyof OrbConfig; label: string; min: number; max: number }[]
              ).map((item) => (
                <div key={item.key} className="orb-slider-item">
                  <div className="orb-slider-head">
                    <span>{item.label}</span>
                    <span className="mono">{filters.orbs[item.key].toFixed(2)}°</span>
                  </div>
                  <input
                    type="range"
                    min={item.min}
                    max={item.max}
                    step={0.25}
                    value={filters.orbs[item.key]}
                    onChange={(e) => onOrbOverride(item.key, Number(e.target.value))}
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
