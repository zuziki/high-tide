import { useMemo, useState } from 'react';
import {
  Calendar,
  CheckCheck,
  Download,
  Image as ImageIcon,
  Printer,
  RotateCcw,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import type {
  ChartRecord,
  EventAnnotation,
  HotspotBucket,
  PassGroup,
  ProfectionInfo,
  SetupBand,
  TriggerPin,
} from '../types/astro';
import { formatDegree, formatOrb } from '../lib/astro/constants';
import { generateCuratedIcs, triggerDownload } from '../lib/export/ics';
import { buildTimelineSvg, downloadTimelinePng } from '../lib/export/timelineSvg';

interface ExportModalProps {
  chart: ChartRecord;
  year: number;
  profection: ProfectionInfo;
  bands: SetupBand[];
  allPins: TriggerPin[];
  passGroups: PassGroup[];
  hotspots: HotspotBucket[];
  annotations: Record<string, EventAnnotation>;
  onToggleStar: (pinId: string) => void;
  onReplaceStarredForYear: (selectedPinIds: string[]) => void;
  onPrint: () => void;
  onClose: () => void;
}

function shortDate(d: Date): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(d);
}

export function ExportModal({
  chart,
  year,
  profection,
  bands,
  allPins,
  passGroups,
  hotspots,
  annotations,
  onToggleStar,
  onReplaceStarredForYear,
  onPrint,
  onClose,
}: ExportModalProps) {
  const [showAllHits, setShowAllHits] = useState(false);
  const [exportingImg, setExportingImg] = useState(false);

  const nonMoonPins = useMemo(
    () =>
      [...allPins]
        .filter((p) => !p.isFastMoonOnly)
        .sort((a, b) => a.exactUtc.getTime() - b.exactUtc.getTime()),
    [allPins]
  );

  const starredPins = useMemo(
    () =>
      allPins
        .filter((p) => annotations[p.id]?.starred)
        .sort((a, b) => a.exactUtc.getTime() - b.exactUtc.getTime()),
    [allPins, annotations]
  );

  const suggestedTopPins = useMemo(
    () =>
      [...nonMoonPins]
        .sort((a, b) => b.weight - a.weight || a.tightestOrb - b.tightestOrb)
        .slice(0, 8),
    [nonMoonPins]
  );

  const listToDisplay = showAllHits ? nonMoonPins : starredPins;
  const slug =
    chart.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'chart';

  const handleDownloadIcs = () => {
    if (starredPins.length === 0) return;
    const ics = generateCuratedIcs(chart, year, starredPins, annotations);
    triggerDownload(`high-tide-${slug}-${year}.ics`, ics, 'text/calendar;charset=utf-8');
  };

  const buildVisualMarkup = () => {
    // If user has starred specific pins, visualize those; otherwise visualize all active hits
    const pinsForGraphic = starredPins.length > 0 ? starredPins : nonMoonPins;
    return buildTimelineSvg({
      chart,
      year,
      profection,
      bands,
      pins: pinsForGraphic,
      passGroups,
      hotspots,
      annotations,
      includeHeader: true,
    });
  };

  const handleDownloadSvg = () => {
    const svg = buildVisualMarkup();
    triggerDownload(`high-tide-${slug}-${year}-timeline.svg`, svg, 'image/svg+xml;charset=utf-8');
  };

  const handleDownloadPng = async () => {
    setExportingImg(true);
    try {
      const svg = buildVisualMarkup();
      await downloadTimelinePng(svg, `high-tide-${slug}-${year}-timeline.png`);
    } finally {
      setExportingImg(false);
    }
  };

  return (
    <div className="modal-backdrop no-print" onClick={onClose}>
      <div
        className="modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div>
            <h2 id="export-modal-title" className="modal-title">
              Export &amp; Consultation Handouts · {year}
            </h2>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              Curate windows for all-day `.ics` calendars, color visual timeline images (`.png` / `.svg`), or printable PDF sheets.
            </span>
          </div>
          <button type="button" className="btn btn-icon" onClick={onClose} aria-label="Close">
            <X size={15} />
          </button>
        </div>

        <div className="modal-body">
          {/* Quick Bulk Selection Controls */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
              <span className="badge badge-solar mono">
                <Star size={11} fill="currentColor" />
                {starredPins.length} / {nonMoonPins.length} selected
              </span>

              <button
                id="select-peak-windows-btn"
                type="button"
                className="btn"
                style={{ padding: '4px 9px', fontSize: 12 }}
                disabled={suggestedTopPins.length === 0}
                onClick={() => onReplaceStarredForYear(suggestedTopPins.map((p) => p.id))}
                title="Reset selection to only the top curated Peak Windows"
              >
                <Sparkles size={12} />
                <span>Curated Peaks (Top {suggestedTopPins.length})</span>
              </button>

              <button
                id="select-all-hits-btn"
                type="button"
                className="btn"
                style={{ padding: '4px 9px', fontSize: 12 }}
                disabled={nonMoonPins.length === 0}
                onClick={() => onReplaceStarredForYear(nonMoonPins.map((p) => p.id))}
                title="Select every hit in this year for export"
              >
                <CheckCheck size={12} />
                <span>Select All ({nonMoonPins.length})</span>
              </button>

              {starredPins.length > 0 && (
                <button
                  id="clear-starred-btn"
                  type="button"
                  className="btn"
                  style={{ padding: '4px 9px', fontSize: 12 }}
                  onClick={() => onReplaceStarredForYear([])}
                  title="Unstar all windows for this year"
                >
                  <RotateCcw size={12} />
                  <span>Clear</span>
                </button>
              )}
            </div>

            <button
              type="button"
              className="btn-pill-toggle"
              onClick={() => setShowAllHits((s) => !s)}
            >
              {showAllHits ? 'Show Selected Only' : `Browse All Hits (${nonMoonPins.length})`}
            </button>
          </div>

          {listToDisplay.length === 0 ? (
            <div className="empty-state" style={{ padding: '24px 16px' }}>
              <Calendar size={22} style={{ color: 'var(--text-muted)' }} />
              <p style={{ margin: 0, fontWeight: 500, color: 'var(--text-primary)' }}>
                No windows selected yet for {year}.
              </p>
              <p style={{ margin: 0, fontSize: 12 }}>
                Use <strong>Curated Peaks</strong> for the top 8 highlights, or <strong>Select All</strong> to export every hit.
              </p>
            </div>
          ) : (
            <div className="library-list">
              {listToDisplay.map((pin) => {
                const isStarred = Boolean(annotations[pin.id]?.starred);
                const note = annotations[pin.id]?.note?.trim();
                return (
                  <div
                    key={pin.id}
                    className={`library-row ${isStarred ? 'is-active' : ''}`}
                    style={{ cursor: 'pointer' }}
                    onClick={() => onToggleStar(pin.id)}
                  >
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, minWidth: 0, flex: 1 }}>
                      <input
                        type="checkbox"
                        checked={isStarred}
                        onChange={() => onToggleStar(pin.id)}
                        onClick={(e) => e.stopPropagation()}
                        style={{ marginTop: 3, accentColor: 'var(--accent-tide)' }}
                        aria-label={`Select ${pin.headline}`}
                      />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: 13 }}>{pin.headline}</div>
                        <div className="mono" style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                          Window: {shortDate(pin.startUtc)} → {shortDate(pin.endUtc)} · Exact: {shortDate(pin.exactUtc)} · Orb {formatOrb(pin.tightestOrb)}
                          {pin.passIndex && pin.passTotal
                            ? ` · Pass ${pin.passIndex}/${pin.passTotal}${pin.isRetrograde ? ' Rx' : ''}`
                            : ''}
                          {pin.releaseDegree !== undefined ? ` · Release ${formatDegree(pin.releaseDegree)}` : ''}
                        </div>
                        {note && (
                          <div style={{ fontSize: 11.5, color: 'var(--accent-tide)', marginTop: 3 }}>
                            Note: "{note}"
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Color Visual Timeline Export Bar */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
              padding: '10px 12px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border-hairline)',
              background: 'var(--bg-elevated)',
            }}
          >
            <div style={{ fontSize: 12 }}>
              <strong>Color Visual Timeline</strong>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                Exports the dual-layer Gantt chart in full observatory color ({starredPins.length > 0 ? `${starredPins.length} selected pins` : `all ${nonMoonPins.length} active pins`}).
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                id="download-timeline-png-btn"
                type="button"
                className="btn"
                disabled={exportingImg}
                onClick={handleDownloadPng}
              >
                <ImageIcon size={13} />
                <span>{exportingImg ? 'Rendering…' : 'Download Color PNG'}</span>
              </button>
              <button
                id="download-timeline-svg-btn"
                type="button"
                className="btn"
                onClick={handleDownloadSvg}
              >
                <Download size={13} />
                <span>Vector SVG</span>
              </button>
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn"
            onClick={() => {
              onClose();
              setTimeout(onPrint, 80);
            }}
          >
            <Printer size={14} />
            <span>Print Color Sheet (Timeline + Table)</span>
          </button>

          <button
            id="download-ics-btn"
            type="button"
            className="btn btn-primary"
            disabled={starredPins.length === 0}
            onClick={handleDownloadIcs}
          >
            <Download size={14} />
            <span>Download .ics ({starredPins.length} window{starredPins.length === 1 ? '' : 's'})</span>
          </button>
        </div>
      </div>
    </div>
  );
}
