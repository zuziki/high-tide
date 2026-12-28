import { useMemo, useState } from 'react';
import { Eye, EyeOff, Focus, RotateCcw } from 'lucide-react';
import type {
  EventAnnotation,
  FilterState,
  HotspotBucket,
  PassGroup,
  SetupBand,
  TriggerPin,
} from '../types/astro';
import { BODY_META, formatOrb } from '../lib/astro/constants';

interface TimelineViewProps {
  year: number;
  viewStart: Date;
  viewEnd: Date;
  bands: SetupBand[];
  pins: TriggerPin[];
  passGroups: PassGroup[];
  hotspots: HotspotBucket[];
  selectedPinId: string | null;
  onSelectPin: (pinId: string) => void;
  annotations: Record<string, EventAnnotation>;
  filters: FilterState;
  onFiltersChange: (patch: Partial<FilterState>) => void;
  onResetFilters: () => void;
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function getPinColor(pin: TriggerPin): string {
  if (pin.category === 'release_activation') return 'var(--accent-tide)';
  if (pin.category === 'transit_conjunction') return 'var(--accent-solar)';
  if (pin.category === 'outer_hard_transit') return 'var(--accent-lunar)';
  if (pin.category === 'eclipse_hit' || pin.category === 'eclipse_echo_trigger') {
    return pin.eclipseKind?.startsWith('lunar') ? 'var(--accent-lunar)' : 'var(--accent-solar)';
  }
  if (pin.category === 'outer_station') return 'var(--accent-station)';
  if (pin.patternKind === 't_square' || pin.patternKind === 'grand_cross') return 'var(--accent-lunar)';
  if (pin.patternKind === 'boomerang') return 'var(--accent-tide)';
  if (pin.patternKind === 'grand_trine') return 'var(--accent-prog)';
  return 'var(--accent-yod)';
}

function bandKindBadge(band: SetupBand): { label: string; cls: string } {
  if (band.kind === 'eclipse_echo') {
    return {
      label: band.eclipseKind?.startsWith('lunar') ? 'Lunar Ec' : 'Solar Ec',
      cls: band.eclipseKind?.startsWith('lunar') ? 'badge-lunar' : 'badge-solar',
    };
  }
  if (band.kind === 'transit_conjunction') return { label: 'Transit ☌', cls: 'badge-solar' };
  if (band.kind === 'outer_hard_transit') return { label: 'Outer', cls: 'badge-lunar' };
  if (band.kind === 'station_arc') return { label: 'Station', cls: 'badge-station' };
  if (band.kind === 'progressed_setup') return { label: 'Progressed', cls: 'badge-prog' };
  if (band.patternKind === 'boomerang') return { label: 'Boomerang', cls: 'badge-exact' };
  if (band.patternKind === 'yod') return { label: 'Yod', cls: 'badge-yod' };
  if (band.patternKind === 't_square' || band.patternKind === 'grand_cross') {
    return { label: band.patternKind === 'grand_cross' ? 'G-Cross' : 'T-Sq', cls: 'badge-lunar' };
  }
  if (band.patternKind === 'grand_trine') return { label: 'G-Trine', cls: 'badge-prog' };
  return { label: 'Setup', cls: 'badge-neutral' };
}

export function TimelineView({
  year,
  viewStart,
  viewEnd,
  bands,
  pins,
  passGroups,
  hotspots,
  selectedPinId,
  onSelectPin,
  annotations,
  filters,
  onFiltersChange,
  onResetFilters,
}: TimelineViewProps) {
  const startMs = viewStart.getTime();
  const endMs = viewEnd.getTime();
  const spanMs = Math.max(1, endMs - startMs);

  const pct = (ms: number) => Math.max(0, Math.min(100, ((ms - startMs) / spanMs) * 100));

  // Build axis ticks based on zoom level
  const axisTicks = useMemo(() => {
    const toPct = (ms: number) => Math.max(0, Math.min(100, ((ms - startMs) / spanMs) * 100));
    const ticks: { posPct: number; label: string }[] = [];
    if (filters.zoom === 'year') {
      for (let m = 0; m < 12; m++) {
        const d = Date.UTC(year, m, 1);
        ticks.push({ posPct: toPct(d), label: MONTH_SHORT[m] });
      }
    } else if (filters.zoom === 'quarter') {
      const startMonth = filters.quarter * 3;
      for (let m = startMonth; m < startMonth + 3; m++) {
        for (const day of [1, 15]) {
          const d = Date.UTC(year, m, day);
          if (d >= startMs && d <= endMs) {
            ticks.push({ posPct: toPct(d), label: `${MONTH_SHORT[m]} ${day}` });
          }
        }
      }
    } else {
      const daysInMonth = new Date(Date.UTC(year, filters.month + 1, 0)).getUTCDate();
      for (let day = 1; day <= daysInMonth; day += 3) {
        const d = Date.UTC(year, filters.month, day);
        ticks.push({ posPct: toPct(d), label: `${MONTH_SHORT[filters.month]} ${day}` });
      }
    }
    return ticks;
  }, [filters.zoom, filters.quarter, filters.month, year, startMs, endMs, spanMs]);

  const [nowMs] = useState(() => Date.now());
  const todayPct = nowMs >= startMs && nowMs <= endMs ? pct(nowMs) : null;

  const pinsByBand = useMemo(() => {
    const map = new Map<string, TriggerPin[]>();
    for (const p of pins) {
      if (p.endUtc.getTime() < startMs || p.startUtc.getTime() > endMs) continue;
      const arr = map.get(p.bandId) ?? [];
      arr.push(p);
      map.set(p.bandId, arr);
    }
    return map;
  }, [pins, startMs, endMs]);

  const passGroupsByBand = useMemo(() => {
    const map = new Map<string, PassGroup[]>();
    for (const pg of passGroups) {
      if (pg.endUtc.getTime() < startMs || pg.startUtc.getTime() > endMs) continue;
      const arr = map.get(pg.bandId) ?? [];
      arr.push(pg);
      map.set(pg.bandId, arr);
    }
    return map;
  }, [passGroups, startMs, endMs]);

  // Visible bands (respect solo & keep order)
  const visibleBands = useMemo(() => {
    const filtered = bands.filter((b) => {
      if (filters.soloBandId && b.id !== filters.soloBandId) return false;
      const hasPins = (pinsByBand.get(b.id)?.length ?? 0) > 0;
      return hasPins || b.kind === 'eclipse_echo' || b.kind === 'progressed_setup';
    });
    return filtered;
  }, [bands, pinsByBand, filters.soloBandId]);

  const visibleHotspots = useMemo(() => {
    const inRange = hotspots.filter(
      (h) => h.endUtc.getTime() >= startMs && h.startUtc.getTime() <= endMs
    );
    const maxScore = Math.max(12, ...inRange.map((h) => h.score));
    return { list: inRange, maxScore };
  }, [hotspots, startMs, endMs]);

  const visiblePinCount = useMemo(() => {
    let total = 0;
    for (const b of visibleBands) {
      if (filters.mutedBandIds.includes(b.id)) continue;
      total += pinsByBand.get(b.id)?.length ?? 0;
    }
    return total;
  }, [visibleBands, pinsByBand, filters.mutedBandIds]);

  const toggleMuteBand = (bandId: string) => {
    const isMuted = filters.mutedBandIds.includes(bandId);
    onFiltersChange({
      mutedBandIds: isMuted
        ? filters.mutedBandIds.filter((id) => id !== bandId)
        : [...filters.mutedBandIds, bandId],
    });
  };

  const toggleSoloBand = (bandId: string) => {
    onFiltersChange({
      soloBandId: filters.soloBandId === bandId ? null : bandId,
    });
  };

  const handleHotspotClick = (bucket: HotspotBucket) => {
    if (bucket.pinIds.length === 0) return;
    // Select highest-weight pin in that peak week
    const matched = pins
      .filter((p) => bucket.pinIds.includes(p.id))
      .sort((a, b) => b.weight - a.weight || a.tightestOrb - b.tightestOrb);
    if (matched[0]) onSelectPin(matched[0].id);
  };

  return (
    <main className="timeline-pane no-print">
      <p
        style={{
          margin: 0,
          fontSize: 12.5,
          color: 'var(--text-secondary)',
          lineHeight: 1.45,
        }}
      >
        Isolates major natal configurations, eclipses, planetary stations, and tight outer transits in one chronological view—leaving out routine daily aspects.
      </p>

      <div className="timeline-status-strip">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span>
            <strong className="mono">{visiblePinCount}</strong> trigger peaks across{' '}
            <strong className="mono">{visibleBands.length}</strong> active setup bands
          </span>
          {filters.soloBandId && (
            <button
              type="button"
              className="btn-pill-toggle active"
              onClick={() => onFiltersChange({ soloBandId: null })}
            >
              Exit Solo Band ×
            </button>
          )}
          {filters.mutedBandIds.length > 0 && (
            <button
              type="button"
              className="btn-pill-toggle"
              onClick={() => onFiltersChange({ mutedBandIds: [] })}
            >
              Unmute {filters.mutedBandIds.length} band(s)
            </button>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 11.5 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span
              style={{
                width: 9,
                height: 9,
                borderRadius: 2,
                transform: 'rotate(45deg)',
                background: 'var(--accent-tide)',
                display: 'inline-block',
              }}
            />
            Release / Boomerang
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span
              style={{
                width: 9,
                height: 9,
                borderRadius: '50%',
                background: 'var(--accent-yod)',
                display: 'inline-block',
              }}
            />
            Yod / Pattern
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span
              style={{
                width: 9,
                height: 9,
                borderRadius: '50%',
                background: 'var(--accent-solar)',
                display: 'inline-block',
              }}
            />
            Eclipse / Transit ☌
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span
              style={{
                width: 9,
                height: 9,
                borderRadius: '50%',
                background: 'var(--accent-station)',
                display: 'inline-block',
              }}
            />
            Station
          </span>
        </div>
      </div>

      <div className="timeline-card">
        {/* Top Convergence / Hotspot Density Strip */}
        <div className="hotspot-row">
          <div
            className="hotspot-gutter"
            title="Shows weeks where multiple separate configurations converge within the same 7-day span. Click any bar to jump to its peak."
          >
            <span className="hotspot-title">Convergence</span>
            <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
              7-day clusters
            </span>
          </div>
          <div className="hotspot-track">
            {axisTicks.map((t, i) => (
              <div key={i} className="track-gridline" style={{ left: `${t.posPct}%` }} />
            ))}
            {todayPct !== null && <div className="today-line" style={{ left: `${todayPct}%` }} />}

            {visibleHotspots.list.map((b, idx) => {
              if (b.pinCount === 0) return null;
              const left = pct(b.startUtc.getTime());
              const right = pct(b.endUtc.getTime());
              const width = Math.max(0.7, right - left - 0.15);
              const heightPct = Math.max(16, Math.round((b.score / visibleHotspots.maxScore) * 92));
              const isHigh = b.pinCount >= 3 || b.score >= visibleHotspots.maxScore * 0.72;
              const isPeak = b.pinCount >= 2;
              const labelDate = `${MONTH_SHORT[b.startUtc.getUTCMonth()]} ${b.startUtc.getUTCDate()}`;

              return (
                <button
                  key={idx}
                  type="button"
                  className={`hotspot-bar ${isHigh ? 'is-high' : isPeak ? 'is-peak' : ''}`}
                  style={{
                    left: `${left}%`,
                    width: `${width}%`,
                    height: `${heightPct}%`,
                  }}
                  onClick={() => handleHotspotClick(b)}
                  title={`7-day window from ${labelDate}: ${b.pinCount} converging event(s) · Click to jump to peak`}
                  aria-label={`Peak week ${labelDate} with ${b.pinCount} triggers`}
                />
              );
            })}
          </div>
        </div>

        {/* Time Axis Row */}
        <div className="axis-row">
          <div
            className="axis-gutter"
            title="Horizontal bands show the underlying configuration; pins mark the exact trigger dates."
          >
            <span>Setup Bands</span>
            <span className="mono" style={{ fontSize: 10 }}>
              {year}
            </span>
          </div>
          <div className="axis-track">
            {axisTicks.map((t, i) => (
              <div key={i} className="axis-tick" style={{ left: `${t.posPct}%` }}>
                {t.label}
              </div>
            ))}
            {todayPct !== null && (
              <div
                className="today-line"
                style={{ left: `${todayPct}%` }}
                title="Today"
              />
            )}
          </div>
        </div>

        {/* Dual-Layer Setup Bands + Sharp Trigger Pins */}
        {visibleBands.length === 0 ? (
          <div className="empty-state">
            <p style={{ margin: 0, fontWeight: 500, color: 'var(--text-primary)' }}>
              Quiet waters — no structural triggers match the current filters in this window.
            </p>
            <p style={{ margin: 0, fontSize: 12.5 }}>
              Try widening the orb preset to Standard/Research, clearing Time Lord filter, or stepping to another year.
            </p>
            <button type="button" className="btn" onClick={onResetFilters} style={{ marginTop: 6 }}>
              <RotateCcw size={13} />
              <span>Reset Signal Filters</span>
            </button>
          </div>
        ) : (
          <div className="band-list">
            {visibleBands.map((band) => {
              const isMuted = filters.mutedBandIds.includes(band.id);
              const isSolo = filters.soloBandId === band.id;
              const bandPins = isMuted ? [] : pinsByBand.get(band.id) ?? [];
              const bandPassGroups = isMuted ? [] : passGroupsByBand.get(band.id) ?? [];
              const badge = bandKindBadge(band);

              const spanLeft = pct(band.startUtc.getTime());
              const spanRight = pct(band.endUtc.getTime());
              const spanWidth = Math.max(1.2, spanRight - spanLeft);

              return (
                <div
                  key={band.id}
                  className={`band-row ${isMuted ? 'is-muted' : ''} ${isSolo ? 'is-solo' : ''}`}
                >
                  <div className="band-gutter">
                    <div className="band-gutter-top">
                      <span className={`badge ${badge.cls}`}>{badge.label}</span>
                      <div className="band-actions">
                        <button
                          type="button"
                          className="band-action-btn"
                          onClick={() => toggleSoloBand(band.id)}
                          title={isSolo ? 'Exit solo view' : 'Solo this setup band'}
                        >
                          <Focus size={10} />
                        </button>
                        <button
                          type="button"
                          className="band-action-btn"
                          onClick={() => toggleMuteBand(band.id)}
                          title={isMuted ? 'Unmute band' : 'Mute band'}
                        >
                          {isMuted ? <Eye size={10} /> : <EyeOff size={10} />}
                        </button>
                      </div>
                    </div>
                    <div
                      className="band-title"
                      title={band.title}
                      style={{ cursor: bandPins.length > 0 ? 'pointer' : 'default' }}
                      onClick={() => {
                        if (bandPins.length === 0) return;
                        const top = [...bandPins].sort(
                          (a, b) => b.weight - a.weight || a.tightestOrb - b.tightestOrb
                        )[0];
                        if (top) onSelectPin(top.id);
                      }}
                    >
                      {band.title}
                    </div>
                    {!isMuted && (
                      <div className="band-subtitle" title={band.subtitle}>
                        {band.subtitle}
                      </div>
                    )}
                  </div>

                  <div className="band-track">
                    {axisTicks.map((t, i) => (
                      <div key={i} className="track-gridline" style={{ left: `${t.posPct}%` }} />
                    ))}
                    {todayPct !== null && (
                      <div className="today-line" style={{ left: `${todayPct}%` }} />
                    )}

                    {/* Layer 1: Muted Background Setup Band */}
                    <div
                      className={`setup-span kind-${band.kind}`}
                      style={{ left: `${spanLeft}%`, width: `${spanWidth}%` }}
                    />

                    {/* Retrograde Triple-Hit Pass Connectors */}
                    {bandPassGroups.map((pg) => {
                      const l = pct(pg.startUtc.getTime());
                      const r = pct(pg.endUtc.getTime());
                      if (r - l < 0.8) return null;
                      return (
                        <div
                          key={pg.id}
                          className="pass-arc-line"
                          style={{ left: `${l}%`, width: `${r - l}%` }}
                          title={pg.label}
                        />
                      );
                    })}

                    {/* Layer 2: Applying->Exact->Separating Orb Capsules + Sharp Trigger Pins */}
                    {bandPins.map((pin) => {
                      const exactPct = pct(pin.exactUtc.getTime());
                      const winLeft = pct(pin.startUtc.getTime());
                      const winRight = pct(pin.endUtc.getTime());
                      const winWidth = Math.max(0.5, winRight - winLeft);
                      const color = getPinColor(pin);
                      const isSelected = selectedPinId === pin.id;
                      const isStarred = Boolean(annotations[pin.id]?.starred);
                      const isDiamond =
                        pin.category === 'release_activation' ||
                        pin.category === 'eclipse_hit' ||
                        pin.category === 'outer_station' ||
                        pin.category === 'transit_conjunction';

                      // Visual crispness based on tightest orb (exact = 1.0 opacity, wider = softer)
                      const crispOpacity = Math.max(0.58, Math.min(1, 1 - pin.tightestOrb / 4.2));

                      const glyph =
                        pin.triggerBody === 'eclipse'
                          ? pin.eclipseKind?.startsWith('lunar')
                            ? '●L'
                            : '◉S'
                          : BODY_META[pin.triggerBody].glyph;
                      const passTag =
                        pin.passIndex && pin.passTotal
                          ? `${pin.passIndex}/${pin.passTotal}${pin.isRetrograde ? 'Rx' : ''}`
                          : pin.isStation
                            ? pin.isStation === 'rx'
                              ? 'SRx'
                              : 'SD'
                            : '';

                      const exactStr = `${MONTH_SHORT[pin.exactUtc.getUTCMonth()]} ${pin.exactUtc.getUTCDate()}`;

                      return (
                        <div key={pin.id}>
                          {/* Applying -> Exact -> Separating ramp capsule */}
                          <div
                            className="orb-window-capsule"
                            style={{
                              left: `${winLeft}%`,
                              width: `${winWidth}%`,
                              background: color,
                              opacity: isSelected ? 0.42 : 0.22,
                            }}
                          />

                          {/* Sharp Peak Pin */}
                          <button
                            type="button"
                            className={`trigger-pin-btn ${isSelected ? 'is-selected' : ''}`}
                            style={{ left: `${exactPct}%` }}
                            onClick={() => onSelectPin(pin.id)}
                            aria-label={`${pin.headline} (${exactStr})`}
                            title={`${pin.headline} · Peak ${exactStr} · Orb ${formatOrb(pin.tightestOrb)}${passTag ? ` · Pass ${passTag}` : ''}`}
                          >
                            <span
                              className={`pin-head ${isDiamond ? 'shape-diamond' : ''} ${
                                pin.uncertain ? 'pin-caution-ring' : ''
                              }`}
                              style={{
                                background: color,
                                opacity: crispOpacity,
                              }}
                            >
                              {isStarred && <span className="pin-star-dot" />}
                            </span>
                            <span className="pin-micro-label">
                              {glyph}
                              {passTag ? ` ${passTag}` : ''}
                            </span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
}
