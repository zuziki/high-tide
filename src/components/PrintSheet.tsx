import { useMemo } from 'react';
import type {
  EventAnnotation,
  HotspotBucket,
  NatalChartData,
  PassGroup,
  ProfectionInfo,
  SetupBand,
  TriggerPin,
} from '../types/astro';
import { BODY_META, SIGNS, formatDegree, formatOrb, ordinalHouse } from '../lib/astro/constants';
import { buildTimelineSvg } from '../lib/export/timelineSvg';

interface PrintSheetProps {
  natal: NatalChartData;
  year: number;
  profection: ProfectionInfo;
  bands: SetupBand[];
  pins: TriggerPin[];
  passGroups: PassGroup[];
  hotspots: HotspotBucket[];
  annotations: Record<string, EventAnnotation>;
}

function fmtDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function PrintSheet({
  natal,
  year,
  profection,
  bands,
  pins,
  passGroups,
  hotspots,
  annotations,
}: PrintSheetProps) {
  const starred = useMemo(
    () =>
      pins
        .filter((p) => annotations[p.id]?.starred)
        .sort((a, b) => a.exactUtc.getTime() - b.exactUtc.getTime()),
    [pins, annotations]
  );

  // If user hasn't starred specific windows, print the top 12 highest-signal windows
  const rows = useMemo(
    () =>
      starred.length > 0
        ? starred
        : [...pins]
            .filter((p) => !p.isFastMoonOnly)
            .sort((a, b) => b.weight - a.weight || a.tightestOrb - b.tightestOrb)
            .slice(0, 12)
            .sort((a, b) => a.exactUtc.getTime() - b.exactUtc.getTime()),
    [starred, pins]
  );

  const colorTimelineSvg = useMemo(
    () =>
      buildTimelineSvg({
        chart: natal.chart,
        year,
        profection,
        bands,
        pins: rows,
        passGroups,
        hotspots,
        annotations,
        includeHeader: false,
      }),
    [natal.chart, year, profection, bands, rows, passGroups, hotspots, annotations]
  );

  const lord = BODY_META[profection.primaryLord];

  return (
    <section className="print-only" aria-label="Printable Year Ahead consultation sheet">
      <div className="print-header">
        <div>
          <h1>
            {year} High Tide Windows — {natal.chart.name}
          </h1>
          <div className="print-meta">
            Born {natal.chart.birthDate}
            {natal.chart.certainty !== 'unknown' && natal.chart.birthTime
              ? ` · ${natal.chart.birthTime}`
              : ' · Birth time unknown'}{' '}
            · {natal.chart.city} ({natal.chart.timezone}) · Certainty: {natal.chart.certainty.toUpperCase()}
          </div>
        </div>
        <div className="print-meta" style={{ textAlign: 'right' }}>
          <div>
            {natal.settings.zodiac.toUpperCase()} · {natal.settings.nodeMode.toUpperCase()} NODE ·{' '}
            {natal.settings.houseSystem.replace('_', ' ').toUpperCase()}
          </div>
          <div>
            Lord of {year}: {lord.name} ({ordinalHouse(profection.primaryHouse)}{' '}
            {SIGNS[profection.primarySignIndex].abbr})
          </div>
        </div>
      </div>

      <div style={{ fontSize: 10.5, marginBottom: 6 }}>
        <strong>Natal Anchors:</strong> Sun {formatDegree(natal.bodies.sun.longitude)} · Moon{' '}
        {formatDegree(natal.bodies.moon.longitude)}
        {natal.chart.certainty !== 'unknown' && (
          <>
            {' '}
            · ASC {formatDegree(natal.bodies.asc.longitude)} · MC{' '}
            {formatDegree(natal.bodies.mc.longitude)} · Ruler: {BODY_META[natal.chartRuler].name}
          </>
        )}
      </div>

      {natal.natalPatterns.length > 0 && (
        <div style={{ fontSize: 10.5, marginBottom: 8 }}>
          <strong>Natal Configurations:</strong>{' '}
          {natal.natalPatterns
            .map(
              (p) =>
                `${p.label}${p.releaseDegree !== undefined ? ` (Release ${formatDegree(p.releaseDegree)})` : ''}`
            )
            .join(' | ')}
        </div>
      )}

      {/* Embedded Full-Color Dual-Layer Visual Timeline */}
      <div
        className="print-visual-timeline"
        dangerouslySetInnerHTML={{ __html: colorTimelineSvg }}
      />

      <div style={{ fontSize: 10.5, color: '#555', marginTop: 8 }}>
        {starred.length > 0
          ? `Showing ${rows.length} selected High Tide windows.`
          : `Showing top ${rows.length} curated peak windows (use Export to select all or customize).`}
      </div>

      <table className="print-table">
        <thead>
          <tr>
            <th style={{ width: '17%' }}>Orb Window</th>
            <th style={{ width: '13%' }}>Exact Peak (UTC)</th>
            <th style={{ width: '40%' }}>Configuration &amp; Trigger</th>
            <th style={{ width: '13%' }}>Orb / Release</th>
            <th style={{ width: '17%' }}>Context / Note</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((pin) => {
            const note = annotations[pin.id]?.note?.trim();
            return (
              <tr key={pin.id}>
                <td className="mono" style={{ fontSize: 9.5 }}>
                  {fmtDate(pin.startUtc)} → {fmtDate(pin.endUtc)}
                </td>
                <td className="mono" style={{ fontSize: 9.5, fontWeight: 600 }}>
                  {pin.exactUtc.toISOString().replace('T', ' ').slice(0, 16)}
                </td>
                <td>
                  <div style={{ fontWeight: 600 }}>{pin.headline}</div>
                  {pin.passIndex && pin.passTotal && (
                    <div className="mono" style={{ fontSize: 9.5 }}>
                      Pass {pin.passIndex}/{pin.passTotal}
                      {pin.isRetrograde ? ' (Rx pivot)' : ''}
                    </div>
                  )}
                </td>
                <td className="mono" style={{ fontSize: 9.5 }}>
                  <div>Orb {formatOrb(pin.tightestOrb)}</div>
                  {pin.releaseDegree !== undefined && (
                    <div>Rel {formatDegree(pin.releaseDegree)}</div>
                  )}
                </td>
                <td style={{ fontSize: 9.5 }}>
                  <div>{pin.houseContext}</div>
                  {note && <div style={{ marginTop: 2, fontStyle: 'italic' }}>"{note}"</div>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
