# High Tide — Dynamic Pattern & Trigger Timeline

A focused, 100% client-side astrological timing instrument that silences routine daily transit noise and lights up only when a structural configuration locks in, an eclipse hits a sensitive degree, or an outer planet stations on a key point.

## Key Features (V1)

- **Dual-Layer Gantt Timeline:** Muted Layer 1 setup bands (natal patterns, 8-month latent eclipse echo bands, outer-planet station locks, optional secondary progressions) paired with sharp Layer 2 trigger pins showing applying → exact → separating orb windows and composite tightness.
- **Curated High-Signal Configurations:**
  - Yods (+ automatic **Boomerang** labeling when the opposite release point is occupied or triggered)
  - T-Squares (+ explicit **Empty-Leg Release** detection)
  - Grand Crosses & opt-in Grand Trines (off by default)
  - Solar & Lunar Eclipses (Total/Annular/Partial/Penumbral, `0°`/`180°` + `90°` nodal bendings) + **Eclipse-as-Setup** latent echo bands triggered by later Mars/Sun transits
  - Outer-planet Retrograde/Direct Stations on sensitive points
  - Connected **Retrograde Triple-Hit Pass Arcs** (`1/3`, `2/3 Rx`, `3/3`)
- **Signal-to-Noise Controls:**
  - 3 opinionated orb presets (**Razor**, **Standard**, **Research**) + custom per-aspect orb sliders
  - Split **Targets** (All Natal vs. Sun/Moon/ASC/MC/Chart Ruler — keeping Natal Moon eligible) vs. **Triggers** (Transiting Moon hidden on yearly view, toggleable for monthly zoom)
  - One-click **Active Time Lord (Annual Profection)** filter
  - Exposed calculation settings (**Tropical/Sidereal**, **True/Mean Node**, **Whole Sign/Placidus**)
- **Dual Chart Entry & Local Library (IndexedDB):**
  - Fast manual birth entry with worldwide GeoNames city atlas (with offline fallback) & inline **Birth-Time Certainty** (`Exact` / `Rounded ±5m` / `Approx ±15m+` / `Unknown`)
  - Client-side database import for **Astro Gold / Solar Fire (`.SFcht`)**, **CSV** (with interactive column mapper), **JSON**, **AAF**, and **Astro-Databank / Astro.com XML**, with automatic **Rodden Rating** (`AA/A/B/C/DD/X`) → certainty mapping
- **Consultation Exports:**
  - Curated all-day `.ics` calendar export (starred windows only, with exact UTC/local peaks, pass #, release points, and 1-line personal notes)
  - Crisp 1-page `@media print` Year Ahead sheet

## Local Development

```bash
npm install
npm run dev
```

## Testing & Build

```bash
npm test
npm run build
```
