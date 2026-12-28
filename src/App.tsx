import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  BodyId,
  CalcSettings,
  ChartRecord,
  EventAnnotation,
  FilterState,
  OrbConfig,
  OrbPresetId,
} from './types/astro';
import { DEFAULT_CALC_SETTINGS, ORB_PRESETS } from './lib/astro/constants';
import { computeHotspotBuckets, computeTimeline } from './lib/astro/timeline';
import {
  STARTER_CHARTS,
  initializeLibrary,
  loadAnnotationsForChart,
  loadCalcSettings,
  saveCalcSettings,
  upsertAnnotation,
} from './lib/db/storage';
import { Header } from './components/Header';
import { FilterBar } from './components/FilterBar';
import { TimelineView } from './components/TimelineView';
import { InspectorDrawer } from './components/InspectorDrawer';
import { ChartModal } from './components/ChartModal';
import { ExportModal } from './components/ExportModal';
import { PrintSheet } from './components/PrintSheet';

const DEFAULT_FILTERS: FilterState = {
  zoom: 'year',
  quarter: 0,
  month: new Date().getUTCMonth(),
  orbPreset: 'standard',
  orbs: { ...ORB_PRESETS.standard },
  targetMode: 'all',
  includeTransitingMoon: false,
  minWeight: 1,
  onlyTimeLord: false,
  includeGrandTrine: false,
  includeProgressions: false,
  includeEclipses: true,
  includeStations: true,
  includeTransitConjunctions: true,
  includeOuterHardTransits: true,
  includeChiron: false,
  hideUncertain: false,
  soloBandId: null,
  mutedBandIds: [],
};

function getInitialUrlParam(key: string): string | null {
  try {
    return new URLSearchParams(window.location.search).get(key);
  } catch {
    return null;
  }
}

export function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('high-tide-theme');
    if (saved === 'dark' || saved === 'light') return saved;
    return 'light';
  });

  const [charts, setCharts] = useState<ChartRecord[]>(STARTER_CHARTS);
  const [libraryReady, setLibraryReady] = useState(false);
  const [activeChartId, setActiveChartId] = useState<string>(() => {
    return (
      getInitialUrlParam('chart') ||
      localStorage.getItem('high-tide-active-chart') ||
      STARTER_CHARTS[0].id
    );
  });
  const [year, setYear] = useState<number>(() => {
    const fromUrl = Number(getInitialUrlParam('year'));
    if (Number.isInteger(fromUrl) && fromUrl >= 1800 && fromUrl <= 2200) return fromUrl;
    const fromStorage = Number(localStorage.getItem('high-tide-active-year'));
    if (Number.isInteger(fromStorage) && fromStorage >= 1800 && fromStorage <= 2200) {
      return fromStorage;
    }
    return new Date().getUTCFullYear();
  });
  const [calcSettings, setCalcSettings] = useState<CalcSettings>(DEFAULT_CALC_SETTINGS);
  const [filters, setFilters] = useState<FilterState>(DEFAULT_FILTERS);
  const [annotations, setAnnotations] = useState<Record<string, EventAnnotation>>({});
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showChartModal, setShowChartModal] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);

  const syncHistory = useCallback((chartId: string, yr: number, push = false) => {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('chart', chartId);
      url.searchParams.set('year', String(yr));
      const state = { chartId, year: yr };
      if (push) {
        window.history.pushState(state, '', url.toString());
      } else {
        window.history.replaceState(state, '', url.toString());
      }
    } catch {
      // Ignore history API restrictions
    }
  }, []);

  // Sync light/dark theme class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    localStorage.setItem('high-tide-theme', theme);
  }, [theme]);

  // Initialize local IndexedDB library and calculation settings
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [loadedCharts, savedCalc] = await Promise.all([
          initializeLibrary(),
          loadCalcSettings(),
        ]);
        if (!mounted) return;
        if (loadedCharts.length > 0) {
          setCharts(loadedCharts);
          const wantedId =
            getInitialUrlParam('chart') || localStorage.getItem('high-tide-active-chart');
          const found = loadedCharts.find((c) => c.id === wantedId);
          const resolvedId = found ? found.id : loadedCharts[0].id;
          setActiveChartId(resolvedId);
          localStorage.setItem('high-tide-active-chart', resolvedId);
          syncHistory(resolvedId, year, false);
        }
        setCalcSettings(savedCalc);
      } catch {
        // Fallback to starter charts in memory if IndexedDB is unavailable
      } finally {
        if (mounted) setLibraryReady(true);
      }
    })();
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Support browser Back / Forward navigation between previously opened charts & years
  useEffect(() => {
    const onPopState = () => {
      const urlChart = getInitialUrlParam('chart');
      const urlYear = Number(getInitialUrlParam('year'));
      if (urlChart && charts.some((c) => c.id === urlChart)) {
        setActiveChartId(urlChart);
        setSelectedPinId(null);
      }
      if (Number.isInteger(urlYear) && urlYear >= 1800 && urlYear <= 2200) {
        setYear(urlYear);
        setSelectedPinId(null);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [charts]);

  const activeChart = useMemo(
    () => charts.find((c) => c.id === activeChartId) ?? charts[0] ?? STARTER_CHARTS[0],
    [charts, activeChartId]
  );

  // Persist active chart & year only after IndexedDB library has loaded (prevents overwriting saved chart)
  useEffect(() => {
    if (!libraryReady) return;
    localStorage.setItem('high-tide-active-chart', activeChart.id);
    localStorage.setItem('high-tide-active-year', String(year));
  }, [libraryReady, activeChart.id, year]);

  // Load starred pins & personal notes for the active chart
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const map = await loadAnnotationsForChart(activeChart.id);
        if (mounted) setAnnotations(map);
      } catch {
        if (mounted) setAnnotations({});
      }
    })();
    return () => {
      mounted = false;
    };
  }, [activeChart.id]);

  // Close modals on Escape key
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowChartModal(false);
        setShowExportModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Compute current zoom date window
  const { viewStart, viewEnd } = useMemo(() => {
    if (filters.zoom === 'quarter') {
      const mStart = filters.quarter * 3;
      return {
        viewStart: new Date(Date.UTC(year, mStart, 1, 0, 0, 0)),
        viewEnd: new Date(Date.UTC(year, mStart + 3, 0, 23, 59, 59)),
      };
    }
    if (filters.zoom === 'month') {
      return {
        viewStart: new Date(Date.UTC(year, filters.month, 1, 0, 0, 0)),
        viewEnd: new Date(Date.UTC(year, filters.month + 1, 0, 23, 59, 59)),
      };
    }
    return {
      viewStart: new Date(Date.UTC(year, 0, 1, 0, 0, 0)),
      viewEnd: new Date(Date.UTC(year, 11, 31, 23, 59, 59)),
    };
  }, [year, filters.zoom, filters.quarter, filters.month]);

  // Run the dynamic ephemeris & pattern timeline engine
  const timeline = useMemo(
    () =>
      computeTimeline(activeChart, {
        year,
        orbs: filters.orbs,
        settings: calcSettings,
        includeGrandTrine: filters.includeGrandTrine,
        includeProgressions: filters.includeProgressions,
        includeEclipses: filters.includeEclipses,
        includeStations: filters.includeStations,
        includeTransitConjunctions: filters.includeTransitConjunctions,
        includeOuterHardTransits: filters.includeOuterHardTransits,
        includeChiron: filters.includeChiron,
        includeTransitingMoon: filters.includeTransitingMoon,
        moonRangeStart: viewStart,
        moonRangeEnd: viewEnd,
      }),
    [
      activeChart,
      year,
      filters.orbs,
      calcSettings,
      filters.includeGrandTrine,
      filters.includeProgressions,
      filters.includeEclipses,
      filters.includeStations,
      filters.includeTransitConjunctions,
      filters.includeOuterHardTransits,
      filters.includeChiron,
      filters.includeTransitingMoon,
      viewStart,
      viewEnd,
    ]
  );

  // Apply split Signal-to-Noise filters (Targets vs Triggers vs Active Time Lord vs Uncertainty)
  const filteredPins = useMemo(() => {
    const lumAnglesRuler = new Set<BodyId>([
      'sun',
      'moon',
      'asc',
      'mc',
      timeline.natal.chartRuler,
    ]);
    const activeTimeLords = new Set<BodyId>(timeline.profection.activeLords);

    return timeline.pins.filter((pin) => {
      if (filters.hideUncertain && pin.uncertain) return false;

      // Minimum weight filter (keep Transiting Moon visible if user explicitly toggled it ON)
      if (!pin.isFastMoonOnly && pin.weight < filters.minWeight) return false;

      // Target focus filter: check NATAL targets involved (Natal Moon stays eligible!)
      if (filters.targetMode === 'luminaries_angles') {
        const hitsPriorityTarget =
          (pin.targetBody && lumAnglesRuler.has(pin.targetBody)) ||
          pin.involvedBodies.some((b) => b !== pin.triggerBody && lumAnglesRuler.has(b));
        if (!hitsPriorityTarget) return false;
      }

      // Annual Profection Active Time Lord filter
      if (filters.onlyTimeLord) {
        const involvesLord =
          (pin.triggerBody !== 'eclipse' && activeTimeLords.has(pin.triggerBody)) ||
          pin.involvedBodies.some((b) => activeTimeLords.has(b));
        if (!involvesLord) return false;
      }

      return true;
    });
  }, [
    timeline.pins,
    timeline.natal.chartRuler,
    timeline.profection.activeLords,
    filters.hideUncertain,
    filters.minWeight,
    filters.targetMode,
    filters.onlyTimeLord,
  ]);

  const filteredHotspots = useMemo(
    () => computeHotspotBuckets(filteredPins, timeline.rangeStart, timeline.rangeEnd),
    [filteredPins, timeline.rangeStart, timeline.rangeEnd]
  );

  const selectedPin = useMemo(
    () => filteredPins.find((p) => p.id === selectedPinId) ?? null,
    [filteredPins, selectedPinId]
  );

  const starredCount = useMemo(
    () => timeline.pins.filter((p) => annotations[p.id]?.starred).length,
    [timeline.pins, annotations]
  );

  const handleFiltersChange = useCallback((patch: Partial<FilterState>) => {
    setFilters((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleOrbPresetChange = useCallback((preset: Exclude<OrbPresetId, 'custom'>) => {
    setFilters((prev) => ({
      ...prev,
      orbPreset: preset,
      orbs: { ...ORB_PRESETS[preset] },
    }));
  }, []);

  const handleOrbOverride = useCallback((key: keyof OrbConfig, value: number) => {
    setFilters((prev) => ({
      ...prev,
      orbPreset: 'custom',
      orbs: { ...prev.orbs, [key]: value },
    }));
  }, []);

  const handleCalcSettingsChange = useCallback((patch: Partial<CalcSettings>) => {
    setCalcSettings((prev) => {
      const next = { ...prev, ...patch };
      saveCalcSettings(next).catch(() => {});
      return next;
    });
  }, []);

  const handleToggleStar = useCallback(
    async (pinId: string) => {
      const current = Boolean(annotations[pinId]?.starred);
      const updated = await upsertAnnotation(activeChart.id, pinId, { starred: !current });
      setAnnotations((prev) => ({ ...prev, [pinId]: updated }));
    },
    [activeChart.id, annotations]
  );

  const handleStarMany = useCallback(
    async (pinIds: string[]) => {
      const updates: Record<string, EventAnnotation> = {};
      for (const pinId of pinIds) {
        updates[pinId] = await upsertAnnotation(activeChart.id, pinId, { starred: true });
      }
      setAnnotations((prev) => ({ ...prev, ...updates }));
    },
    [activeChart.id]
  );

  const handleReplaceStarredForYear = useCallback(
    async (selectedPinIds: string[]) => {
      const selectedSet = new Set(selectedPinIds);
      const updates: Record<string, EventAnnotation> = {};
      for (const pin of timeline.pins) {
        const shouldStar = selectedSet.has(pin.id);
        const currentlyStarred = Boolean(annotations[pin.id]?.starred);
        if (shouldStar !== currentlyStarred) {
          updates[pin.id] = await upsertAnnotation(activeChart.id, pin.id, {
            starred: shouldStar,
          });
        }
      }
      if (Object.keys(updates).length > 0) {
        setAnnotations((prev) => ({ ...prev, ...updates }));
      }
    },
    [activeChart.id, timeline.pins, annotations]
  );

  const handleSaveNote = useCallback(
    async (pinId: string, note: string) => {
      const updated = await upsertAnnotation(activeChart.id, pinId, { note });
      setAnnotations((prev) => ({ ...prev, [pinId]: updated }));
    },
    [activeChart.id]
  );

  const handleLibraryChanged = useCallback(async (selectId?: string) => {
    const list = await initializeLibrary();
    setCharts(list);
    if (selectId && list.some((c) => c.id === selectId)) {
      setActiveChartId(selectId);
      setSelectedPinId(null);
    } else if (list.length > 0) {
      setActiveChartId((curr) => (list.some((c) => c.id === curr) ? curr : list[0].id));
    }
  }, []);

  const handleResetFilters = useCallback(() => {
    setFilters((prev) => ({
      ...DEFAULT_FILTERS,
      zoom: prev.zoom,
      quarter: prev.quarter,
      month: prev.month,
    }));
  }, []);

  return (
    <div className="app-shell">
      <Header
        activeChart={activeChart}
        orbPreset={filters.orbPreset}
        onOrbPresetChange={handleOrbPresetChange}
        starredCount={starredCount}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onOpenChartModal={() => setShowChartModal(true)}
        onOpenExportModal={() => setShowExportModal(true)}
        onPrintSheet={() => window.print()}
      />

      <FilterBar
        year={year}
        onYearChange={(y) => {
          setYear(y);
          setSelectedPinId(null);
          syncHistory(activeChart.id, y, true);
        }}
        filters={filters}
        onFiltersChange={handleFiltersChange}
        onOrbOverride={handleOrbOverride}
        calcSettings={calcSettings}
        onCalcSettingsChange={handleCalcSettingsChange}
        profection={timeline.profection}
        showAdvanced={showAdvanced}
        onToggleAdvanced={() => setShowAdvanced((s) => !s)}
        isUncertainChart={
          activeChart.certainty === 'approx' || activeChart.certainty === 'unknown'
        }
      />

      <div className="workspace no-print">
        <TimelineView
          year={year}
          viewStart={viewStart}
          viewEnd={viewEnd}
          bands={timeline.bands}
          pins={filteredPins}
          passGroups={timeline.passGroups}
          hotspots={filteredHotspots}
          selectedPinId={selectedPin?.id ?? null}
          onSelectPin={(id) => setSelectedPinId(id)}
          annotations={annotations}
          filters={filters}
          onFiltersChange={handleFiltersChange}
          onResetFilters={handleResetFilters}
        />

        <InspectorDrawer
          natal={timeline.natal}
          year={year}
          profection={timeline.profection}
          selectedPin={selectedPin}
          allPins={filteredPins}
          annotations={annotations}
          onSelectPin={setSelectedPinId}
          onToggleStar={handleToggleStar}
          onSaveNote={handleSaveNote}
          onStarTopPeaks={handleStarMany}
        />
      </div>

      {/* Crisp Color @media print Consultation Sheet (Visual Timeline + Table) */}
      <PrintSheet
        natal={timeline.natal}
        year={year}
        profection={timeline.profection}
        bands={timeline.bands}
        pins={filteredPins}
        passGroups={timeline.passGroups}
        hotspots={filteredHotspots}
        annotations={annotations}
      />

      {showChartModal && (
        <ChartModal
          charts={charts}
          activeChartId={activeChart.id}
          onSelectChart={(c) => {
            setActiveChartId(c.id);
            setSelectedPinId(null);
            setFilters((prev) => ({ ...prev, soloBandId: null, mutedBandIds: [] }));
            syncHistory(c.id, year, true);
          }}
          onLibraryChanged={handleLibraryChanged}
          onClose={() => setShowChartModal(false)}
        />
      )}

      {showExportModal && (
        <ExportModal
          chart={activeChart}
          year={year}
          profection={timeline.profection}
          bands={timeline.bands}
          allPins={timeline.pins}
          passGroups={timeline.passGroups}
          hotspots={filteredHotspots}
          annotations={annotations}
          onToggleStar={handleToggleStar}
          onReplaceStarredForYear={handleReplaceStarredForYear}
          onPrint={() => window.print()}
          onClose={() => setShowExportModal(false)}
        />
      )}
    </div>
  );
}

export default App;
