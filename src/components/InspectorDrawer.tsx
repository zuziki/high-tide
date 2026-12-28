import {
  AlertTriangle,
  Crown,
  Star,
  X,
} from 'lucide-react';
import type {
  EventAnnotation,
  NatalChartData,
  ProfectionInfo,
  TriggerPin,
} from '../types/astro';
import {
  BODY_META,
  SIGNS,
  formatDegree,
  formatDegreeWithGlyph,
  formatOrb,
  ordinalHouse,
} from '../lib/astro/constants';

interface InspectorDrawerProps {
  natal: NatalChartData;
  year: number;
  profection: ProfectionInfo;
  selectedPin: TriggerPin | null;
  allPins: TriggerPin[];
  annotations: Record<string, EventAnnotation>;
  onSelectPin: (pinId: string | null) => void;
  onToggleStar: (pinId: string) => void;
  onSaveNote: (pinId: string, note: string) => void;
  onStarTopPeaks: (pinIds: string[]) => void;
}

function formatUtcDateTime(d: Date): string {
  return d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

function formatLocalDateTime(d: Date): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'short',
    }).format(d);
  } catch {
    return formatUtcDateTime(d);
  }
}

function formatShortDate(d: Date): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(d);
}

export function InspectorDrawer({
  natal,
  year,
  profection,
  selectedPin,
  allPins,
  annotations,
  onSelectPin,
  onToggleStar,
  onSaveNote,
  onStarTopPeaks,
}: InspectorDrawerProps) {
  if (!selectedPin) {
    // Year Ahead Overview Digest when no pin is selected
    const topPeaks = [...allPins]
      .filter((p) => !p.isFastMoonOnly)
      .sort((a, b) => b.weight - a.weight || a.tightestOrb - b.tightestOrb)
      .slice(0, 7);

    const primaryLord = BODY_META[profection.primaryLord];
    const secondaryLord = profection.secondaryLord ? BODY_META[profection.secondaryLord] : null;

    return (
      <aside className="inspector-pane no-print" aria-label="Year overview inspector">
        <div className="inspector-header">
          <span className="readout-label">{year} Structural Overview</span>
          <h2 className="inspector-headline">{natal.chart.name}</h2>
          <span className="readout-sub">
            {natal.chart.birthDate}
            {natal.chart.certainty !== 'unknown' && natal.chart.birthTime
              ? ` · ${natal.chart.birthTime}`
              : ' · Unknown birth time'}{' '}
            · {natal.chart.city}
          </span>
        </div>

        {/* Core Chart Anchors */}
        <div className="readout-grid">
          <div className="readout-box">
            <span className="readout-label">Sun / Moon</span>
            <span className="readout-val">
              ☉ {formatDegree(natal.bodies.sun.longitude)}
            </span>
            <span className="readout-val" style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
              ☽ {formatDegree(natal.bodies.moon.longitude)}
            </span>
          </div>

          <div className="readout-box">
            <span className="readout-label">Angles / Ruler</span>
            {natal.chart.certainty === 'unknown' ? (
              <span className="readout-sub">Angles muted (no birth time)</span>
            ) : (
              <>
                <span className="readout-val">
                  ASC {formatDegree(natal.bodies.asc.longitude)}
                </span>
                <span className="readout-sub">
                  Ruler: {BODY_META[natal.chartRuler].name}
                </span>
              </>
            )}
          </div>

          <div className="readout-box full">
            <span className="readout-label">Nodal Axis &amp; Chiron</span>
            <span className="readout-val" style={{ fontSize: 12 }}>
              ☊ {formatDegree(natal.bodies.northNode.longitude)} ({natal.settings.nodeMode}) · ⚷{' '}
              {formatDegree(natal.bodies.chiron.longitude)}
            </span>
          </div>

          <div className="readout-box full">
            <span className="readout-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Crown size={11} style={{ color: 'var(--accent-solar)' }} />
              Annual Profection ({year})
            </span>
            <span className="readout-val">
              {primaryLord.glyph} {primaryLord.name} · {ordinalHouse(profection.primaryHouse)} house (
              {SIGNS[profection.primarySignIndex].name})
            </span>
            {secondaryLord && profection.transitionDate && (
              <span className="readout-sub">
                Shifts on {formatShortDate(profection.transitionDate)} (
                {secondaryLord.name} · {ordinalHouse(profection.secondaryHouse || 1)})
              </span>
            )}
          </div>
        </div>

        {/* Detected Natal Configurations */}
        <div>
          <h3 className="drawer-section-title">
            Natal Configurations ({natal.natalPatterns.length})
          </h3>
          {natal.natalPatterns.length === 0 ? (
            <p style={{ margin: 0, fontSize: 12, color: 'var(--text-muted)' }}>
              No tight natal Yod/T-Square/Grand Cross at current orb preset. Dynamic transits still light up 2-body natal anchors &amp; eclipses.
            </p>
          ) : (
            <ul className="geometry-list">
              {natal.natalPatterns.map((p) => (
                <li key={p.id}>
                  <div>{p.label}</div>
                  {p.releaseDegree !== undefined && (
                    <div style={{ color: 'var(--accent-tide)', marginTop: 2 }}>
                      {p.kind === 't_square' ? 'Empty leg' : 'Release'}: {formatDegreeWithGlyph(p.releaseDegree)}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Top High Tide Peaks */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 className="drawer-section-title" style={{ margin: 0 }}>
              Peak Windows ({topPeaks.length})
            </h3>
            {topPeaks.length > 0 && (
              <button
                type="button"
                className="btn-pill-toggle"
                onClick={() => onStarTopPeaks(topPeaks.map((p) => p.id))}
                title="Star these top peak windows for curated .ics export & print"
              >
                <Star size={11} />
                <span>Star Top {topPeaks.length}</span>
              </button>
            )}
          </div>

          <div className="peak-list">
            {topPeaks.map((pin) => {
              const starred = Boolean(annotations[pin.id]?.starred);
              return (
                <button
                  key={pin.id}
                  type="button"
                  className="peak-list-item"
                  onClick={() => onSelectPin(pin.id)}
                >
                  <div className="peak-item-top">
                    <span>
                      {starred && (
                        <Star
                          size={11}
                          fill="var(--accent-solar)"
                          color="var(--accent-solar)"
                          style={{ verticalAlign: '-1px', marginRight: 4 }}
                        />
                      )}
                      {pin.shortLabel}
                      {pin.passIndex && pin.passTotal
                        ? ` · ${pin.passIndex}/${pin.passTotal}${pin.isRetrograde ? ' Rx' : ''}`
                        : ''}
                    </span>
                    <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      {formatShortDate(pin.exactUtc)}
                    </span>
                  </div>
                  <span className="peak-item-sub">
                    Orb {formatOrb(pin.tightestOrb)}
                    {pin.houseContext ? ` · ${pin.houseContext}` : ''}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </aside>
    );
  }

  // Selected Trigger Pin Structural Readout
  const ann = annotations[selectedPin.id];
  const isStarred = Boolean(ann?.starred);
  const note = ann?.note ?? '';

  const relatedPasses = selectedPin.passGroupId
    ? allPins
        .filter((p) => p.passGroupId === selectedPin.passGroupId)
        .sort((a, b) => a.exactUtc.getTime() - b.exactUtc.getTime())
    : [];

  const tightnessPct = Math.max(8, Math.min(100, Math.round((1 - selectedPin.tightestOrb / 3.0) * 100)));

  return (
    <aside className="inspector-pane no-print" aria-label="Trigger pin structural inspector">
      <div className="inspector-header">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
            <span className="badge badge-neutral">
              {selectedPin.category === 'release_activation'
                ? 'Release / Empty Leg'
                : selectedPin.category === 'eclipse_hit'
                  ? 'Eclipse Hit'
                  : selectedPin.category === 'eclipse_echo_trigger'
                    ? 'Eclipse Echo'
                    : selectedPin.category === 'outer_station'
                      ? 'Outer Station'
                      : selectedPin.category === 'transit_conjunction'
                        ? 'Transit-to-transit ☌'
                        : selectedPin.category === 'outer_hard_transit'
                          ? 'Outer Hard Transit'
                          : 'Structural Pattern'}
            </span>
            {selectedPin.passIndex && selectedPin.passTotal && (
              <span className="badge badge-yod mono">
                Pass {selectedPin.passIndex}/{selectedPin.passTotal}
                {selectedPin.isRetrograde ? ' Rx' : ''}
              </span>
            )}
            {selectedPin.isStation && (
              <span className="badge badge-station mono">
                {selectedPin.isStation === 'rx' ? 'Stations Rx' : 'Stations Direct'}
              </span>
            )}
          </div>

          <button
            type="button"
            className="btn btn-icon"
            onClick={() => onSelectPin(null)}
            title="Back to Year Overview"
            aria-label="Close pin details"
          >
            <X size={14} />
          </button>
        </div>

        <h2 className="inspector-headline">{selectedPin.headline}</h2>

        {selectedPin.uncertain && (
          <div className="badge badge-approx" style={{ alignSelf: 'flex-start', padding: '4px 8px' }}>
            <AlertTriangle size={12} />
            <span>Approximate / unknown birth time — verify angle or Moon degree</span>
          </div>
        )}
        {!selectedPin.uncertain &&
          natal.chart.certainty === 'rounded_5m' &&
          selectedPin.involvedBodies.some((b) => BODY_META[b].isAngle) && (
            <div className="badge badge-neutral" style={{ alignSelf: 'flex-start', padding: '3px 8px' }}>
              <span>5-min rounded birth time · ~1.2° angle margin</span>
            </div>
          )}
      </div>

      {/* Curate for Export Action */}
      <button
        id="star-selected-pin-btn"
        type="button"
        className={`btn ${isStarred ? 'btn-primary' : ''}`}
        onClick={() => onToggleStar(selectedPin.id)}
      >
        <Star size={14} fill={isStarred ? 'currentColor' : 'none'} />
        <span>{isStarred ? 'Starred for .ics & Print Export' : 'Star Window for Export'}</span>
      </button>

      {/* Crisp Structural Readout Grid */}
      <div className="readout-grid">
        <div className="readout-box full">
          <span className="readout-label">Exact Peak</span>
          <span className="readout-val">{formatUtcDateTime(selectedPin.exactUtc)}</span>
          <span className="readout-sub">Local: {formatLocalDateTime(selectedPin.exactUtc)}</span>
        </div>

        <div className="readout-box full">
          <span className="readout-label">Orb Window (Applying → Separating)</span>
          <span className="readout-val">
            {formatShortDate(selectedPin.startUtc)} → {formatShortDate(selectedPin.endUtc)}
          </span>
          <span className="readout-sub">
            Peak degree: {formatDegreeWithGlyph(selectedPin.triggerDegree)}
          </span>
        </div>

        <div className="readout-box">
          <span className="readout-label">Tightest Orb</span>
          <span className="readout-val">{formatOrb(selectedPin.tightestOrb)}</span>
          <div className="tightness-bar-track" title="Composite exactness">
            <div className="tightness-bar-fill" style={{ width: `${tightnessPct}%` }} />
          </div>
        </div>

        <div className="readout-box">
          <span className="readout-label">
            {selectedPin.releaseDegree !== undefined ? 'Release Point' : 'Target Degree'}
          </span>
          <span className="readout-val" style={{ color: 'var(--accent-tide)' }}>
            {formatDegree(selectedPin.releaseDegree ?? selectedPin.targetDegree)}
          </span>
          {selectedPin.compositeOrb !== undefined && (
            <span className="readout-sub">Avg leg: {formatOrb(selectedPin.compositeOrb)}</span>
          )}
        </div>

        {selectedPin.houseContext && (
          <div className="readout-box full">
            <span className="readout-label">House &amp; Rulership Chain</span>
            <span className="readout-val" style={{ fontSize: 12 }}>
              {selectedPin.houseContext}
            </span>
          </div>
        )}
      </div>

      {/* Retrograde Pass Arc Navigator */}
      {relatedPasses.length > 1 && (
        <div>
          <h3 className="drawer-section-title">Retrograde Pass Story</h3>
          <div className="pass-nav">
            {relatedPasses.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`pass-pill ${p.id === selectedPin.id ? 'active' : ''}`}
                onClick={() => onSelectPin(p.id)}
              >
                {p.passIndex}/{p.passTotal}
                {p.isRetrograde ? ' Rx' : ''} · {formatShortDate(p.exactUtc)}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Structural Leg Geometry Breakdown */}
      <div>
        <h3 className="drawer-section-title">Geometry &amp; Legs</h3>
        <ul className="geometry-list">
          {selectedPin.legDetails.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
      </div>

      {/* 1-Line Local Personal Note (Calibration / Rectification Journal) */}
      <div className="note-box">
        <label htmlFor="pin-personal-note" className="drawer-section-title" style={{ margin: 0 }}>
          1-Line Personal Note (Saved Locally)
        </label>
        <input
          id="pin-personal-note"
          type="text"
          className="note-input"
          placeholder='e.g. "Contract signed 1 day before exact"'
          value={note}
          onChange={(e) => onSaveNote(selectedPin.id, e.target.value)}
        />
        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
          Included automatically in curated .ics descriptions &amp; printed sheets.
        </span>
      </div>
    </aside>
  );
}
