import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Database,
  Download,
  Edit3,
  FolderUp,
  Loader2,
  MapPin,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { BirthTimeCertainty, ChartRecord, RoddenRating } from '../types/astro';
import {
  preloadOfflineCities,
  searchCities,
  searchCitiesWorldwide,
  type CityMatch,
} from '../lib/geo/cities';
import {
  detectImportFormat,
  inspectCsv,
  parseAafDatabase,
  parseAdbXmlDatabase,
  parseCsvWithMapping,
  parseJsonDatabase,
  parseSfchtDatabase,
  type CsvColumnMapping,
  type CsvPreview,
  type ImportSummary,
} from '../lib/importers';
import {
  bulkImportCharts,
  deleteChart,
  exportFullBackupJson,
  restoreFullBackupJson,
  saveChart,
} from '../lib/db/storage';
import { triggerDownload } from '../lib/export/ics';

interface ChartModalProps {
  charts: ChartRecord[];
  activeChartId: string;
  onSelectChart: (chart: ChartRecord) => void;
  onLibraryChanged: (selectId?: string) => Promise<void>;
  onClose: () => void;
}

type TabId = 'library' | 'manual' | 'import';

function formatCertaintyBadge(c: ChartRecord): { label: string; cls: string; warn: boolean } {
  const warn = c.certainty === 'approx' || c.certainty === 'unknown';
  const baseLabel =
    c.certainty === 'exact'
      ? 'exact'
      : c.certainty === 'rounded_5m'
        ? '±5m'
        : c.certainty === 'approx'
          ? 'approx ±15m'
          : 'no time';

  return {
    label: c.roddenRating ? `Rodden ${c.roddenRating} · ${baseLabel}` : baseLabel,
    cls:
      c.certainty === 'exact'
        ? 'badge-exact'
        : c.certainty === 'rounded_5m'
          ? 'badge-neutral'
          : 'badge-approx',
    warn,
  };
}

export function ChartModal({
  charts,
  activeChartId,
  onSelectChart,
  onLibraryChanged,
  onClose,
}: ChartModalProps) {
  const [tab, setTab] = useState<TabId>('library');

  // Library filter state
  const [query, setQuery] = useState('');
  const [selectedTag, setSelectedTag] = useState<string>('All');
  const backupInputRef = useRef<HTMLInputElement>(null);
  const [backupMsg, setBackupMsg] = useState('');

  // Manual entry form state
  const [editId, setEditId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [birthDate, setBirthDate] = useState('1990-06-15');
  const [birthTime, setBirthTime] = useState('12:00');
  const [certainty, setCertainty] = useState<BirthTimeCertainty>('exact');
  const [roddenRating, setRoddenRating] = useState<RoddenRating>('');
  const [cityQuery, setCityQuery] = useState('');
  const [citySuggestions, setCitySuggestions] = useState<CityMatch[]>([]);
  const [citySearching, setCitySearching] = useState(false);
  const [cityMenuOpen, setCityMenuOpen] = useState(false);
  const [city, setCity] = useState('');
  const [country, setCountry] = useState('');
  const [latitude, setLatitude] = useState('50.0755');
  const [longitude, setLongitude] = useState('14.4378');
  const [timezone, setTimezone] = useState('Europe/Prague');
  const [tagsText, setTagsText] = useState('Clients');
  const [formError, setFormError] = useState('');

  // Import state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [importFilename, setImportFilename] = useState('');
  const [rawImportText, setRawImportText] = useState('');
  const [csvPreview, setCsvPreview] = useState<CsvPreview | null>(null);
  const [csvMapping, setCsvMapping] = useState<CsvColumnMapping | null>(null);
  const [importTag, setImportTag] = useState('Imported');
  const [importSummary, setImportSummary] = useState<ImportSummary | null>(null);
  const [importError, setImportError] = useState('');
  const [importResultMsg, setImportResultMsg] = useState('');
  const [treatMidnightNoonUnknown, setTreatMidnightNoonUnknown] = useState(true);
  const [mark5MinRounded, setMark5MinRounded] = useState(false);

  const isMidnightOrNoon = (t: string) => t === '00:00' || t === '12:00';
  const isFiveMinRounded = (t: string) => {
    const m = t.match(/^\d{2}:(\d{2})$/);
    if (!m) return false;
    return parseInt(m[1], 10) % 5 === 0;
  };

  // Warm the offline city atlas lazily once the Chart modal opens
  useEffect(() => {
    preloadOfflineCities().catch(() => {});
  }, []);

  // Debounced full worldwide GeoNames city search (async external sync only)
  useEffect(() => {
    const trimmed = cityQuery.trim();
    if (!cityMenuOpen || trimmed.length < 2) return;

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setCitySearching(true);
      try {
        const matches = await searchCitiesWorldwide(trimmed, 12, controller.signal);
        if (!controller.signal.aborted) {
          setCitySuggestions(matches);
          setCitySearching(false);
        }
      } catch {
        if (!controller.signal.aborted) {
          setCitySearching(false);
        }
      }
    }, 220);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [cityQuery, cityMenuOpen]);

  const allTags = useMemo(() => {
    const set = new Set<string>(['All']);
    for (const c of charts) {
      for (const t of c.tags) set.add(t);
    }
    return Array.from(set);
  }, [charts]);

  const filteredCharts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return charts
      .filter((c) => {
        if (selectedTag !== 'All' && !c.tags.includes(selectedTag)) return false;
        if (!q) return true;
        return (
          c.name.toLowerCase().includes(q) ||
          c.city.toLowerCase().includes(q) ||
          c.birthDate.includes(q) ||
          c.tags.some((t) => t.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  }, [charts, query, selectedTag]);

  const startEditChart = (chart: ChartRecord) => {
    setEditId(chart.id);
    setName(chart.name);
    setBirthDate(chart.birthDate);
    setBirthTime(chart.birthTime);
    setCertainty(chart.certainty);
    setRoddenRating(chart.roddenRating ?? '');
    setCity(chart.city);
    setCityQuery(chart.country ? `${chart.city}, ${chart.country}` : chart.city);
    setCityMenuOpen(false);
    setCountry(chart.country ?? '');
    setLatitude(String(chart.latitude));
    setLongitude(String(chart.longitude));
    setTimezone(chart.timezone);
    setTagsText(chart.tags.join(', '));
    setFormError('');
    setTab('manual');
  };

  const resetManualForm = () => {
    setEditId(null);
    setName('');
    setBirthDate('1990-06-15');
    setBirthTime('12:00');
    setCertainty('exact');
    setRoddenRating('');
    setCity('');
    setCityQuery('');
    setCityMenuOpen(false);
    setCitySuggestions([]);
    setCountry('');
    setLatitude('50.0755');
    setLongitude('14.4378');
    setTimezone('Europe/Prague');
    setTagsText('Clients');
    setFormError('');
  };

  const handleCityInput = (val: string) => {
    setCityQuery(val);
    setCity(val);
    const trimmed = val.trim();
    if (trimmed.length < 2) {
      setCityMenuOpen(false);
      setCitySuggestions([]);
      setCitySearching(false);
    } else {
      setCityMenuOpen(true);
      setCitySuggestions(searchCities(trimmed, 10));
    }
  };

  const pickCity = (match: CityMatch) => {
    setCity(match.city);
    setCityQuery(match.displayLabel);
    setCountry(match.country);
    setLatitude(match.latitude.toFixed(4));
    setLongitude(match.longitude.toFixed(4));
    setTimezone(match.timezone);
    setCityMenuOpen(false);
    setCitySuggestions([]);
  };

  const handleSaveManual = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!name.trim()) {
      setFormError('Please enter a chart name or label.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) {
      setFormError('Please enter a valid birth date (YYYY-MM-DD).');
      return;
    }
    const latNum = Number(latitude);
    const lonNum = Number(longitude);
    if (!Number.isFinite(latNum) || !Number.isFinite(lonNum)) {
      setFormError('Latitude and longitude must be valid decimal numbers.');
      return;
    }

    const now = Date.now();
    const id = editId ?? `manual-${now}-${Math.random().toString(36).slice(2, 6)}`;
    const record: ChartRecord = {
      id,
      name: name.trim(),
      birthDate,
      birthTime: certainty === 'unknown' ? '' : birthTime || '12:00',
      certainty,
      roddenRating: roddenRating || undefined,
      city: city.trim() || `${latNum.toFixed(2)}, ${lonNum.toFixed(2)}`,
      country: country.trim() || undefined,
      latitude: latNum,
      longitude: lonNum,
      timezone: timezone.trim() || 'UTC',
      tags: tagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      createdAt: now,
      updatedAt: now,
    };

    await saveChart(record);
    await onLibraryChanged(record.id);
    onSelectChart(record);
    onClose();
  };

  const handleDelete = async (chartId: string) => {
    if (charts.length <= 1) return;
    await deleteChart(chartId);
    await onLibraryChanged();
  };

  const handleExportBackup = async () => {
    const json = await exportFullBackupJson();
    triggerDownload(
      `high-tide-backup-${new Date().toISOString().slice(0, 10)}.json`,
      json,
      'application/json'
    );
  };

  const handleRestoreBackup = async (file: File) => {
    try {
      const text = await file.text();
      const count = await restoreFullBackupJson(text);
      await onLibraryChanged();
      setBackupMsg(`Restored ${count} chart(s) and local annotations.`);
    } catch (err) {
      setBackupMsg(`Restore failed: ${err instanceof Error ? err.message : 'Invalid JSON'}`);
    }
  };

  const processImportFile = async (file: File) => {
    setImportError('');
    setImportResultMsg('');
    setCsvPreview(null);
    setCsvMapping(null);
    setImportSummary(null);
    setImportFilename(file.name);

    try {
      // Handle binary Solar Fire / Astro Gold .SFcht files directly
      if (file.name.toLowerCase().endsWith('.sfcht')) {
        const buffer = await file.arrayBuffer();
        const summary = parseSfchtDatabase(buffer, file.name);
        const derivedTag = summary.charts[0]?.tags[0] || 'Astro Gold';
        setImportTag(derivedTag);
        setImportSummary(summary);
        return;
      }

      await preloadOfflineCities();
      const text = await file.text();
      setRawImportText(text);
      const format = detectImportFormat(file.name, text);

      if (format === 'csv') {
        const preview = inspectCsv(text);
        setCsvPreview(preview);
        setCsvMapping(preview.suggestedMapping);
        setImportSummary(parseCsvWithMapping(text, preview.suggestedMapping, importTag));
      } else if (format === 'json') {
        setImportSummary(parseJsonDatabase(text));
      } else if (format === 'aaf') {
        setImportSummary(parseAafDatabase(text));
      } else {
        setImportSummary(parseAdbXmlDatabase(text));
      }
    } catch (err) {
      setImportError(
        `Could not parse ${file.name}: ${err instanceof Error ? err.message : 'Unknown format error'}`
      );
    }
  };

  const updateCsvMapping = (field: keyof CsvColumnMapping, column: string) => {
    if (!csvMapping || !rawImportText) return;
    const next = { ...csvMapping, [field]: column };
    setCsvMapping(next);
    setImportSummary(parseCsvWithMapping(rawImportText, next, importTag));
  };

  const commitImport = async () => {
    if (!importSummary || importSummary.charts.length === 0) return;
    const processed = importSummary.charts.map((c) => {
      let nextCertainty: BirthTimeCertainty = c.certainty;
      let nextTime = c.birthTime;

      if (treatMidnightNoonUnknown && isMidnightOrNoon(c.birthTime) && c.roddenRating !== 'AA') {
        nextCertainty = 'unknown';
        nextTime = '';
      } else if (
        mark5MinRounded &&
        nextCertainty === 'exact' &&
        isFiveMinRounded(c.birthTime)
      ) {
        nextCertainty = 'rounded_5m';
      }

      return {
        ...c,
        birthTime: nextTime,
        certainty: nextCertainty,
        tags: importTag.trim()
          ? Array.from(new Set([...c.tags, importTag.trim()]))
          : c.tags,
      };
    });
    const { imported, duplicates } = await bulkImportCharts(processed);
    await onLibraryChanged(processed[0]?.id);
    setImportResultMsg(
      `Imported ${imported} chart(s) locally${duplicates > 0 ? ` · ${duplicates} duplicate(s) skipped` : ''}.`
    );
    setTab('library');
  };

  const cycleChartCertainty = async (chart: ChartRecord) => {
    const order: BirthTimeCertainty[] = ['exact', 'rounded_5m', 'approx', 'unknown'];
    const idx = order.indexOf(chart.certainty);
    const next = order[(idx + 1) % order.length];
    await saveChart({
      ...chart,
      certainty: next,
      birthTime: next === 'unknown' ? '' : chart.birthTime || '12:00',
    });
    await onLibraryChanged();
  };

  const exactMidnightNoonCount = useMemo(
    () =>
      charts.filter(
        (c) => c.certainty === 'exact' && isMidnightOrNoon(c.birthTime) && c.roddenRating !== 'AA'
      ).length,
    [charts]
  );

  const handleAutoFlagMidnightNoon = async () => {
    let updated = 0;
    for (const c of charts) {
      if (c.certainty === 'exact' && isMidnightOrNoon(c.birthTime) && c.roddenRating !== 'AA') {
        await saveChart({ ...c, certainty: 'unknown', birthTime: '' });
        updated++;
      }
    }
    if (updated > 0) {
      await onLibraryChanged();
      setBackupMsg(`Marked ${updated} chart(s) with 00:00 / 12:00 as Unknown birth time.`);
    }
  };

  return (
    <div className="modal-backdrop no-print" onClick={onClose}>
      <div
        className="modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="chart-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div>
            <h2 id="chart-modal-title" className="modal-title">
              Charts &amp; Local Library
            </h2>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              100% client-side IndexedDB storage — birth data never leaves your browser.
            </span>
          </div>
          <button type="button" className="btn btn-icon" onClick={onClose} aria-label="Close">
            <X size={15} />
          </button>
        </div>

        <div className="modal-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'library'}
            className={`modal-tab ${tab === 'library' ? 'active' : ''}`}
            onClick={() => setTab('library')}
          >
            <Database size={14} />
            <span>Library ({charts.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'manual'}
            className={`modal-tab ${tab === 'manual' ? 'active' : ''}`}
            onClick={() => {
              if (tab !== 'manual') resetManualForm();
              setTab('manual');
            }}
          >
            <Plus size={14} />
            <span>{editId ? 'Edit Chart' : 'Manual Entry'}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'import'}
            className={`modal-tab ${tab === 'import' ? 'active' : ''}`}
            onClick={() => setTab('import')}
          >
            <FolderUp size={14} />
            <span>Import Database</span>
          </button>
        </div>

        <div className="modal-body">
          {/* TAB 1: CHART LIBRARY */}
          {tab === 'library' && (
            <>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <div style={{ position: 'relative', flex: 1, minWidth: 200 }}>
                  <Search
                    size={14}
                    style={{
                      position: 'absolute',
                      left: 10,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      color: 'var(--text-muted)',
                    }}
                  />
                  <input
                    id="library-search-input"
                    type="text"
                    className="input"
                    style={{ width: '100%', paddingLeft: 32 }}
                    placeholder="Search charts by name, city, date, or tag..."
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </div>
                <button type="button" className="btn" onClick={handleExportBackup}>
                  <Download size={13} />
                  <span>Backup JSON</span>
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => backupInputRef.current?.click()}
                >
                  <Upload size={13} />
                  <span>Restore</span>
                </button>
                <input
                  ref={backupInputRef}
                  type="file"
                  accept=".json"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleRestoreBackup(f);
                    e.target.value = '';
                  }}
                />
              </div>

              {backupMsg && (
                <div className="badge badge-exact" style={{ alignSelf: 'flex-start', padding: '5px 10px' }}>
                  {backupMsg}
                </div>
              )}
              {importResultMsg && (
                <div className="badge badge-exact" style={{ alignSelf: 'flex-start', padding: '5px 10px' }}>
                  <Check size={12} />
                  <span>{importResultMsg}</span>
                </div>
              )}

              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                {allTags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    className={`btn-pill-toggle ${selectedTag === tag ? 'active' : ''}`}
                    onClick={() => setSelectedTag(tag)}
                  >
                    {tag}
                  </button>
                ))}
                {exactMidnightNoonCount > 0 && (
                  <button
                    type="button"
                    className="btn-pill-toggle active-solar"
                    style={{ marginLeft: 'auto' }}
                    onClick={handleAutoFlagMidnightNoon}
                    title="Astro Gold requires entering 00:00 or 12:00 for untimed charts. Click to mark them Unknown."
                  >
                    Flag {exactMidnightNoonCount} × 00:00/12:00 as Unknown
                  </button>
                )}
              </div>

              <div className="library-list">
                {filteredCharts.length === 0 ? (
                  <div className="empty-state" style={{ padding: '24px 12px' }}>
                    <span>No charts match "{query}".</span>
                  </div>
                ) : (
                  filteredCharts.map((c) => {
                    const isActive = c.id === activeChartId;
                    const cert = formatCertaintyBadge(c);
                    return (
                      <div key={c.id} className={`library-row ${isActive ? 'is-active' : ''}`}>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                            <strong style={{ fontSize: 13.5 }}>{c.name}</strong>
                            <button
                              type="button"
                              className={`badge ${cert.cls}`}
                              style={{ border: 'none' }}
                              onClick={() => cycleChartCertainty(c)}
                              title="Click to cycle birth-time certainty (Exact → ±5m → Approx → Unknown)"
                            >
                              {cert.warn && <AlertTriangle size={10} />}
                              {cert.label}
                            </button>
                            {c.tags.map((t) => (
                              <span key={t} className="badge badge-neutral">
                                {t}
                              </span>
                            ))}
                          </div>
                          <div className="mono" style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                            {c.birthDate}
                            {c.certainty !== 'unknown' && c.birthTime ? ` · ${c.birthTime}` : ' · time unknown'} ·{' '}
                            {c.city}
                            {c.country ? `, ${c.country}` : ''} ({c.timezone})
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                          <button
                            type="button"
                            className={`btn ${isActive ? 'btn-primary' : ''}`}
                            onClick={() => {
                              onSelectChart(c);
                              onClose();
                            }}
                          >
                            {isActive ? 'Active' : 'Load'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-icon"
                            onClick={() => startEditChart(c)}
                            title="Edit chart"
                          >
                            <Edit3 size={13} />
                          </button>
                          {charts.length > 1 && (
                            <button
                              type="button"
                              className="btn btn-icon"
                              onClick={() => handleDelete(c.id)}
                              title="Delete chart"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </>
          )}

          {/* TAB 2: MANUAL ENTRY */}
          {tab === 'manual' && (
            <form id="manual-chart-form" onSubmit={handleSaveManual} style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
              <div className="form-grid-2">
                <div className="field-stack">
                  <label htmlFor="m-name">Name / Client Label</label>
                  <input
                    id="m-name"
                    type="text"
                    className="input"
                    placeholder="e.g. Elena K."
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                  />
                </div>
                <div className="field-stack">
                  <label htmlFor="m-tags">Tags (comma-separated)</label>
                  <input
                    id="m-tags"
                    type="text"
                    className="input"
                    placeholder="Clients, Family, Research"
                    value={tagsText}
                    onChange={(e) => setTagsText(e.target.value)}
                  />
                </div>
              </div>

              <div className="form-grid-2">
                <div className="field-stack">
                  <label htmlFor="m-date">Birth Date (Local)</label>
                  <input
                    id="m-date"
                    type="date"
                    className="input mono"
                    value={birthDate}
                    onChange={(e) => setBirthDate(e.target.value)}
                    required
                  />
                </div>

                <div className="field-stack">
                  <label htmlFor="m-time">Birth Time &amp; Certainty</label>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      id="m-time"
                      type="time"
                      className="input mono"
                      style={{ flex: 1 }}
                      value={birthTime}
                      disabled={certainty === 'unknown'}
                      onChange={(e) => setBirthTime(e.target.value)}
                    />
                    <select
                      id="m-certainty"
                      className="select"
                      value={certainty}
                      onChange={(e) => setCertainty(e.target.value as BirthTimeCertainty)}
                      aria-label="Birth time certainty"
                    >
                      <option value="exact">Exact</option>
                      <option value="rounded_5m">Rounded (±5m)</option>
                      <option value="approx">Approx (±15m+)</option>
                      <option value="unknown">Unknown</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Worldwide GeoNames City Autocomplete (with offline fallback) */}
              <div className="field-stack city-dropdown">
                <label htmlFor="m-city" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span>
                    <MapPin size={11} style={{ verticalAlign: '-1px', marginRight: 4 }} />
                    Birth City (Worldwide GeoNames Atlas)
                  </span>
                  {citySearching && (
                    <span style={{ fontSize: 11, color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Loader2 size={11} style={{ animation: 'spin 1s linear infinite' }} />
                      Searching…
                    </span>
                  )}
                </label>
                <input
                  id="m-city"
                  type="text"
                  className="input"
                  placeholder="Type any town or city worldwide, e.g. Kroměříž, Písek, Sedona, Zurich..."
                  value={cityQuery}
                  onFocus={() => {
                    if (cityQuery.trim().length >= 2) setCityMenuOpen(true);
                  }}
                  onChange={(e) => handleCityInput(e.target.value)}
                  autoComplete="off"
                />
                {cityMenuOpen && citySuggestions.length > 0 && (
                  <div className="city-results">
                    {citySuggestions.map((m, idx) => (
                      <button
                        key={`${m.city}-${m.latitude.toFixed(3)}-${m.longitude.toFixed(3)}-${idx}`}
                        type="button"
                        className="city-result-item"
                        onClick={() => pickCity(m)}
                      >
                        <span>{m.displayLabel}</span>
                        <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 8, flexShrink: 0 }}>
                          {m.timezone}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="form-grid-2">
                <div className="field-stack">
                  <label htmlFor="m-lat">Latitude / Longitude</label>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      id="m-lat"
                      type="text"
                      className="input mono"
                      style={{ flex: 1 }}
                      value={latitude}
                      onChange={(e) => setLatitude(e.target.value)}
                      placeholder="Lat"
                    />
                    <input
                      id="m-lon"
                      type="text"
                      className="input mono"
                      style={{ flex: 1 }}
                      value={longitude}
                      onChange={(e) => setLongitude(e.target.value)}
                      placeholder="Lon"
                    />
                  </div>
                </div>

                <div className="form-grid-2">
                  <div className="field-stack">
                    <label htmlFor="m-tz">Timezone (IANA / UTC±)</label>
                    <input
                      id="m-tz"
                      type="text"
                      className="input mono"
                      value={timezone}
                      onChange={(e) => setTimezone(e.target.value)}
                    />
                  </div>
                  <div className="field-stack">
                    <label htmlFor="m-rodden">Rodden Rating</label>
                    <select
                      id="m-rodden"
                      className="select"
                      value={roddenRating}
                      onChange={(e) => setRoddenRating(e.target.value as RoddenRating)}
                    >
                      <option value="">None</option>
                      <option value="AA">AA (Birth record)</option>
                      <option value="A">A (Memory/quoted)</option>
                      <option value="B">B (Biography)</option>
                      <option value="C">C (Caution)</option>
                      <option value="DD">DD (Dirty data)</option>
                      <option value="X">X (No time)</option>
                    </select>
                  </div>
                </div>
              </div>

              {formError && (
                <div className="badge badge-lunar" style={{ alignSelf: 'flex-start', padding: '5px 10px' }}>
                  {formError}
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
                <button type="button" className="btn" onClick={() => setTab('library')}>
                  Cancel
                </button>
                <button id="save-manual-chart-btn" type="submit" className="btn btn-primary">
                  <Check size={14} />
                  <span>{editId ? 'Update & Load Chart' : 'Save & Load Chart'}</span>
                </button>
              </div>
            </form>
          )}

          {/* TAB 3: DATABASE IMPORT */}
          {tab === 'import' && (
            <>
              <div
                className={`dropzone ${isDragging ? 'is-dragging' : ''}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f) processImportFile(f);
                }}
              >
                <FolderUp size={24} style={{ color: 'var(--accent-tide)' }} />
                <strong style={{ fontSize: 14 }}>
                  Drop a chart database here, or choose a file
                </strong>
                <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  Supports <strong>Astro Gold / Solar Fire (.SFcht)</strong>, <strong>CSV</strong> (with column mapper),{' '}
                  <strong>JSON</strong>, <strong>AAF</strong>, and <strong>Astro-Databank / Astro.com XML</strong>.
                </span>
                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Rodden ratings (AA/A/B/C/DD/X) automatically map Birth-Time Certainty · Parsed 100% locally in your browser.
                </span>
                <button
                  type="button"
                  className="btn"
                  style={{ marginTop: 4 }}
                  onClick={() => fileInputRef.current?.click()}
                >
                  Select File
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".sfcht,.SFcht,.csv,.json,.aaf,.xml,.txt"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) processImportFile(f);
                    e.target.value = '';
                  }}
                />
              </div>

              {importError && (
                <div className="badge badge-lunar" style={{ alignSelf: 'flex-start', padding: '6px 10px' }}>
                  {importError}
                </div>
              )}

              {/* Interactive CSV Column Mapper */}
              {csvPreview && csvMapping && (
                <div
                  style={{
                    border: '1px solid var(--border-hairline)',
                    borderRadius: 'var(--radius-md)',
                    padding: 12,
                    background: 'var(--bg-elevated)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                  }}
                >
                  <h3 className="drawer-section-title" style={{ margin: 0 }}>
                    CSV Column Mapper · {importFilename} ({csvPreview.totalRows} rows)
                  </h3>
                  <div className="calc-grid">
                    {(
                      [
                        ['name', 'Name'],
                        ['birthDate', 'Birth Date *'],
                        ['birthTime', 'Birth Time'],
                        ['city', 'City / Place'],
                        ['latitude', 'Latitude'],
                        ['longitude', 'Longitude'],
                        ['timezone', 'Timezone'],
                        ['roddenRating', 'Rodden Rating'],
                      ] as [keyof CsvColumnMapping, string][]
                    ).map(([field, label]) => (
                      <div key={field} className="field-stack">
                        <label>{label}</label>
                        <select
                          className="select"
                          value={csvMapping[field]}
                          onChange={(e) => updateCsvMapping(field, e.target.value)}
                        >
                          <option value="">(None / Auto)</option>
                          {csvPreview.headers.map((h) => (
                            <option key={h} value={h}>
                              {h}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Import Summary Preview */}
              {importSummary && (
                <div
                  style={{
                    border: '1px solid var(--accent-tide)',
                    borderRadius: 'var(--radius-md)',
                    padding: 12,
                    background: 'var(--accent-tide-soft)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <strong style={{ fontSize: 13.5 }}>
                      Ready to import {importSummary.charts.length} chart(s) ({importSummary.format.toUpperCase()})
                    </strong>
                    <span className="mono" style={{ fontSize: 11.5 }}>
                      {importSummary.unknownTimeCount} unknown time · {importSummary.skippedRows} skipped
                    </span>
                  </div>

                  {importSummary.charts.length > 0 && (
                    <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                      Preview:{' '}
                      {importSummary.charts
                        .slice(0, 4)
                        .map((c) => `${c.name} (${c.birthDate})`)
                        .join(' · ')}
                      {importSummary.charts.length > 4
                        ? ` · +${importSummary.charts.length - 4} more`
                        : ''}
                    </div>
                  )}

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12 }}>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={treatMidnightNoonUnknown}
                        onChange={(e) => setTreatMidnightNoonUnknown(e.target.checked)}
                        style={{ accentColor: 'var(--accent-tide)' }}
                      />
                      <span>
                        Treat <strong>00:00</strong> &amp; <strong>12:00</strong> as Unknown birth time (Astro Gold convention ·{' '}
                        <span className="mono">
                          {importSummary.charts.filter((c) => isMidnightOrNoon(c.birthTime)).length}
                        </span>{' '}
                        detected)
                      </span>
                    </label>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={mark5MinRounded}
                        onChange={(e) => setMark5MinRounded(e.target.checked)}
                        style={{ accentColor: 'var(--accent-tide)' }}
                      />
                      <span>
                        Mark 5-minute increments (<code>:00/:05/:10…</code>) as <strong>Rounded (±5m)</strong> (
                        <span className="mono">
                          {
                            importSummary.charts.filter(
                              (c) => !isMidnightOrNoon(c.birthTime) && isFiveMinRounded(c.birthTime)
                            ).length
                          }
                        </span>{' '}
                        detected)
                      </span>
                    </label>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <label htmlFor="import-tag-input" style={{ fontSize: 12, fontWeight: 500 }}>
                      Apply tag:
                    </label>
                    <input
                      id="import-tag-input"
                      type="text"
                      className="input"
                      style={{ width: 160 }}
                      value={importTag}
                      onChange={(e) => setImportTag(e.target.value)}
                    />
                    <button
                      id="commit-import-btn"
                      type="button"
                      className="btn btn-primary"
                      style={{ marginLeft: 'auto' }}
                      disabled={importSummary.charts.length === 0}
                      onClick={commitImport}
                    >
                      <Check size={14} />
                      <span>Import {importSummary.charts.length} Chart(s) to Library</span>
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
