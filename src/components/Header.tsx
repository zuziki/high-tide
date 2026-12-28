import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Download,
  Moon,
  Printer,
  Sun,
  Users,
} from 'lucide-react';
import type { ChartRecord, OrbPresetId } from '../types/astro';

interface HeaderProps {
  activeChart: ChartRecord;
  year: number;
  onYearChange: (y: number) => void;
  orbPreset: OrbPresetId;
  onOrbPresetChange: (preset: Exclude<OrbPresetId, 'custom'>) => void;
  starredCount: number;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onOpenChartModal: () => void;
  onOpenExportModal: () => void;
  onPrintSheet: () => void;
}

export function Header({
  activeChart,
  year,
  onYearChange,
  orbPreset,
  onOrbPresetChange,
  starredCount,
  theme,
  onToggleTheme,
  onOpenChartModal,
  onOpenExportModal,
  onPrintSheet,
}: HeaderProps) {
  const certaintyLabel =
    activeChart.certainty === 'exact'
      ? activeChart.roddenRating
        ? `Rodden ${activeChart.roddenRating}`
        : 'Exact'
      : activeChart.certainty === 'approx'
        ? activeChart.roddenRating
          ? `Approx · ${activeChart.roddenRating}`
          : 'Approx ±15m'
        : 'No Birth Time';

  return (
    <header className="app-header no-print">
      <div className="brand-group">
        <svg
          className="brand-mark"
          viewBox="0 0 32 32"
          fill="none"
          aria-hidden="true"
        >
          <rect width="32" height="32" rx="7" fill="currentColor" opacity="0.09" />
          <path
            d="M4.5 21C8.2 21 10.4 10.5 16 10.5C21.6 10.5 23.8 21 27.5 21"
            stroke="var(--accent-solar)"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <line
            x1="16"
            y1="5.5"
            x2="16"
            y2="26.5"
            stroke="var(--accent-tide)"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeDasharray="2 2.2"
          />
          <circle cx="16" cy="10.5" r="2.8" fill="var(--accent-tide)" />
        </svg>
        <div className="brand-title-wrap">
          <h1 className="brand-title">High Tide</h1>
          <span className="brand-subtitle">Dynamic Pattern &amp; Trigger Timeline</span>
        </div>
      </div>

      <div className="header-controls">
        <button
          id="open-chart-library-btn"
          type="button"
          className="chart-picker-btn"
          onClick={onOpenChartModal}
          title="Switch chart, add birth data manually, or import a chart database"
        >
          <Users size={15} style={{ flexShrink: 0, color: 'var(--accent-tide)' }} />
          <div className="chart-picker-meta">
            <span className="chart-picker-name">{activeChart.name}</span>
            <span className="chart-picker-sub">
              {activeChart.birthDate}
              {activeChart.certainty !== 'unknown' && activeChart.birthTime
                ? ` · ${activeChart.birthTime}`
                : ' · time unknown'}
            </span>
          </div>
          <span
            className={`badge ${
              activeChart.certainty === 'exact' ? 'badge-exact' : 'badge-approx'
            }`}
          >
            {activeChart.certainty !== 'exact' && <AlertTriangle size={10} />}
            {certaintyLabel}
          </span>
        </button>

        <div className="year-stepper" aria-label="Select year">
          <button
            id="prev-year-btn"
            type="button"
            onClick={() => onYearChange(year - 1)}
            title="Previous year"
          >
            <ChevronLeft size={15} />
          </button>
          <span className="year-stepper-val">{year}</span>
          <button
            id="next-year-btn"
            type="button"
            onClick={() => onYearChange(year + 1)}
            title="Next year"
          >
            <ChevronRight size={15} />
          </button>
        </div>

        <div className="segmented" role="group" aria-label="Orb strictness preset">
          {(['razor', 'standard', 'research'] as const).map((preset) => (
            <button
              key={preset}
              id={`orb-preset-${preset}`}
              type="button"
              className={orbPreset === preset ? 'active' : ''}
              onClick={() => onOrbPresetChange(preset)}
              title={
                preset === 'razor'
                  ? 'Razor: 1.0° tight orbs for acute exactness'
                  : preset === 'standard'
                    ? 'Standard: 1.5° quincunx/eclipse, 2.0° hard aspects'
                    : 'Research: wider 2.5°–3.5° orb sweep'
              }
            >
              {preset.charAt(0).toUpperCase() + preset.slice(1)}
            </button>
          ))}
        </div>

        <button
          id="open-export-btn"
          type="button"
          className="btn"
          onClick={onOpenExportModal}
          title="Export curated peak windows to .ics calendar"
        >
          <Download size={14} />
          <span>Export .ics</span>
          {starredCount > 0 && <span className="star-count-pill">{starredCount}</span>}
        </button>

        <button
          id="print-sheet-btn"
          type="button"
          className="btn btn-icon"
          onClick={onPrintSheet}
          title="Print 1-page Year Ahead consultation sheet"
          aria-label="Print Year Ahead sheet"
        >
          <Printer size={15} />
        </button>

        <button
          id="toggle-theme-btn"
          type="button"
          className="btn btn-icon"
          onClick={onToggleTheme}
          title={theme === 'dark' ? 'Switch to archival light theme' : 'Switch to observatory dark theme'}
          aria-label="Toggle light and dark theme"
        >
          {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
        </button>
      </div>
    </header>
  );
}
