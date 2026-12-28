import { useMemo, useState } from 'react';
import { Calendar, Check, Download, Printer, Star, X } from 'lucide-react';
import type { ChartRecord, EventAnnotation, TriggerPin } from '../types/astro';
import { formatDegree, formatOrb } from '../lib/astro/constants';
import { generateCuratedIcs, triggerDownload } from '../lib/export/ics';

interface ExportModalProps {
  chart: ChartRecord;
  year: number;
  allPins: TriggerPin[];
  annotations: Record<string, EventAnnotation>;
  onToggleStar: (pinId: string) => void;
  onStarMany: (pinIds: string[]) => void;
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
  allPins,
  annotations,
  onToggleStar,
  onStarMany,
  onPrint,
  onClose,
}: ExportModalProps) {
  const [showUnstarred, setShowUnstarred] = useState(false);

  const starredPins = useMemo(
    () =>
      allPins
        .filter((p) => annotations[p.id]?.starred)
        .sort((a, b) => a.exactUtc.getTime() - b.exactUtc.getTime()),
    [allPins, annotations]
  );

  const suggestedTopPins = useMemo(
    () =>
      [...allPins]
        .filter((p) => !p.isFastMoonOnly)
        .sort((a, b) => b.weight - a.weight || a.tightestOrb - b.tightestOrb)
        .slice(0, 8),
    [allPins]
  );

  const listToDisplay = showUnstarred
    ? [...allPins].filter((p) => !p.isFastMoonOnly).sort((a, b) => a.exactUtc.getTime() - b.exactUtc.getTime())
    : starredPins;

  const handleDownloadIcs = () => {
    if (starredPins.length === 0) return;
    const ics = generateCuratedIcs(chart, year, starredPins, annotations);
    const slug = chart.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'chart';
    triggerDownload(`high-tide-${slug}-${year}.ics`, ics, 'text/calendar;charset=utf-8');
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
              Curated Calendar Export · {year}
            </h2>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              Exports clean all-day orb windows (no 3:14 AM alerts) with exact UTC/local peaks, pass #, release points &amp; notes.
            </span>
          </div>
          <button type="button" className="btn btn-icon" onClick={onClose} aria-label="Close">
            <X size={15} />
          </button>
        </div>

        <div className="modal-body">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <span className="badge badge-solar mono">
                <Star size={11} fill="currentColor" />
                {starredPins.length} starred
              </span>
              {starredPins.length === 0 && suggestedTopPins.length > 0 && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => onStarMany(suggestedTopPins.map((p) => p.id))}
                >
                  <Check size={13} />
                  <span>Auto-Select Top {suggestedTopPins.length} Peak Windows</span>
                </button>
              )}
            </div>

            <button
              type="button"
              className="btn-pill-toggle"
              onClick={() => setShowUnstarred((s) => !s)}
            >
              {showUnstarred ? 'Show Starred Only' : `Browse All ${year} Peaks (${allPins.filter((p) => !p.isFastMoonOnly).length})`}
            </button>
          </div>

          {listToDisplay.length === 0 ? (
            <div className="empty-state" style={{ padding: '28px 16px' }}>
              <Calendar size={22} style={{ color: 'var(--text-muted)' }} />
              <p style={{ margin: 0, fontWeight: 500, color: 'var(--text-primary)' }}>
                No windows starred yet for {year}.
              </p>
              <p style={{ margin: 0, fontSize: 12 }}>
                Click any trigger pin on the timeline to star it, or click "Auto-Select Top Peak Windows" above.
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
            <span>Print Year Ahead Sheet</span>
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
