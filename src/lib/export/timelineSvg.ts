import type {
  ChartRecord,
  EventAnnotation,
  HotspotBucket,
  PassGroup,
  ProfectionInfo,
  SetupBand,
  TriggerPin,
} from '../../types/astro';
import { BODY_META, SIGNS, ordinalHouse } from '../astro/constants';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const PALETTE = {
  bg: '#faf8f3',
  surface: '#ffffff',
  subtle: '#efeae0',
  border: '#dfd9cc',
  borderStrong: '#c8c0b0',
  textPrimary: '#1a1917',
  textSecondary: '#57534a',
  textMuted: '#857f73',
  tide: '#156f63',
  tideSoft: '#dcf0ec',
  solar: '#b46c14',
  solarSoft: '#f6ead9',
  lunar: '#b34535',
  lunarSoft: '#f7e1dd',
  yod: '#2b5a84',
  yodSoft: '#e1ebf4',
  station: '#7d4868',
  stationSoft: '#efe3eb',
  prog: '#4c6d49',
  progSoft: '#e4ede3',
};

function escXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function truncate(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function pinColor(pin: TriggerPin): string {
  if (pin.category === 'release_activation') return PALETTE.tide;
  if (pin.category === 'transit_conjunction') return PALETTE.solar;
  if (pin.category === 'outer_hard_transit') return PALETTE.lunar;
  if (pin.category === 'eclipse_hit' || pin.category === 'eclipse_echo_trigger') {
    return pin.eclipseKind?.startsWith('lunar') ? PALETTE.lunar : PALETTE.solar;
  }
  if (pin.category === 'outer_station') return PALETTE.station;
  if (pin.patternKind === 't_square' || pin.patternKind === 'grand_cross') return PALETTE.lunar;
  if (pin.patternKind === 'boomerang') return PALETTE.tide;
  if (pin.patternKind === 'grand_trine') return PALETTE.prog;
  return PALETTE.yod;
}

function bandStyle(band: SetupBand): { fill: string; stroke: string; badgeText: string; badgeFg: string } {
  if (band.kind === 'eclipse_echo') {
    const isLunar = band.eclipseKind?.startsWith('lunar');
    return {
      fill: isLunar ? PALETTE.lunarSoft : PALETTE.solarSoft,
      stroke: isLunar ? PALETTE.lunar : PALETTE.solar,
      badgeText: isLunar ? 'Lunar Ec' : 'Solar Ec',
      badgeFg: isLunar ? PALETTE.lunar : PALETTE.solar,
    };
  }
  if (band.kind === 'transit_conjunction') {
    return {
      fill: PALETTE.solarSoft,
      stroke: PALETTE.solar,
      badgeText: 'Transit ☌',
      badgeFg: PALETTE.solar,
    };
  }
  if (band.kind === 'outer_hard_transit') {
    return {
      fill: PALETTE.lunarSoft,
      stroke: PALETTE.lunar,
      badgeText: 'Outer',
      badgeFg: PALETTE.lunar,
    };
  }
  if (band.kind === 'station_arc') {
    return {
      fill: PALETTE.stationSoft,
      stroke: PALETTE.station,
      badgeText: 'Station',
      badgeFg: PALETTE.station,
    };
  }
  if (band.kind === 'progressed_setup') {
    return {
      fill: PALETTE.progSoft,
      stroke: PALETTE.prog,
      badgeText: 'Progressed',
      badgeFg: PALETTE.prog,
    };
  }
  if (band.patternKind === 'boomerang') {
    return {
      fill: PALETTE.tideSoft,
      stroke: PALETTE.tide,
      badgeText: 'Boomerang',
      badgeFg: PALETTE.tide,
    };
  }
  if (band.patternKind === 't_square' || band.patternKind === 'grand_cross') {
    return {
      fill: PALETTE.lunarSoft,
      stroke: PALETTE.lunar,
      badgeText: band.patternKind === 'grand_cross' ? 'G-Cross' : 'T-Sq',
      badgeFg: PALETTE.lunar,
    };
  }
  return {
    fill: PALETTE.yodSoft,
    stroke: PALETTE.yod,
    badgeText: band.patternKind === 'yod' ? 'Yod' : 'Setup',
    badgeFg: PALETTE.yod,
  };
}

export interface TimelineSvgOptions {
  chart: ChartRecord;
  year: number;
  profection: ProfectionInfo;
  bands: SetupBand[];
  pins: TriggerPin[];
  passGroups: PassGroup[];
  hotspots: HotspotBucket[];
  annotations: Record<string, EventAnnotation>;
  includeHeader?: boolean;
}

/**
 * Generates a crisp, self-contained color SVG of the High Tide dual-layer Gantt timeline
 * suitable for client handouts, high-DPI PNG export, and @media print PDF sheets.
 */
export function buildTimelineSvg(opts: TimelineSvgOptions): string {
  const {
    chart,
    year,
    profection,
    bands,
    pins,
    passGroups,
    hotspots,
    annotations,
    includeHeader = true,
  } = opts;

  const width = 1120;
  const gutterW = 246;
  const padX = 18;
  const trackX = padX + gutterW;
  const trackW = width - trackX - padX;
  const headerH = includeHeader ? 68 : 14;
  const hotspotH = 38;
  const axisH = 26;
  const rowH = 54;
  const footerH = 32;

  const rangeStartMs = Date.UTC(year, 0, 1, 0, 0, 0);
  const rangeEndMs = Date.UTC(year, 11, 31, 23, 59, 59);
  const spanMs = Math.max(1, rangeEndMs - rangeStartMs);

  const xAt = (ms: number) => {
    const frac = Math.max(0, Math.min(1, (ms - rangeStartMs) / spanMs));
    return trackX + frac * trackW;
  };

  // Group pins by band
  const pinsByBand = new Map<string, TriggerPin[]>();
  for (const p of pins) {
    const arr = pinsByBand.get(p.bandId) ?? [];
    arr.push(p);
    pinsByBand.set(p.bandId, arr);
  }

  const activeBands = bands.filter(
    (b) => (pinsByBand.get(b.id)?.length ?? 0) > 0 || b.kind === 'eclipse_echo' || b.kind === 'progressed_setup'
  );

  const bodyH = Math.max(rowH, activeBands.length * rowH);
  const totalH = headerH + hotspotH + axisH + bodyH + footerH + 16;

  const out: string[] = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${totalH}" width="${width}" height="${totalH}">`
  );
  out.push(`<rect x="0" y="0" width="${width}" height="${totalH}" fill="${PALETTE.bg}" />`);

  // Header block
  if (includeHeader) {
    const lord = BODY_META[profection.primaryLord];
    out.push(
      `<text x="${padX}" y="30" font-family="Georgia, 'Times New Roman', serif" font-size="22" font-weight="600" fill="${PALETTE.textPrimary}">${escXml(
        `High Tide · ${chart.name} (${year})`
      )}</text>`
    );
    out.push(
      `<text x="${padX}" y="49" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-size="11.5" fill="${PALETTE.textSecondary}">${escXml(
        `Born ${chart.birthDate}${chart.certainty !== 'unknown' && chart.birthTime ? ` · ${chart.birthTime}` : ' · time unknown'} · ${chart.city} · Lord of ${year}: ${lord.name} (${ordinalHouse(profection.primaryHouse)} ${SIGNS[profection.primarySignIndex].abbr})`
      )}</text>`
    );

    // Legend on right side of header
    const legendItems = [
      { label: 'Release / Boomerang', color: PALETTE.tide, diamond: true },
      { label: 'Yod / Pattern', color: PALETTE.yod, diamond: false },
      { label: 'Eclipse', color: PALETTE.solar, diamond: false },
      { label: 'T-Sq / Lunar', color: PALETTE.lunar, diamond: false },
      { label: 'Station', color: PALETTE.station, diamond: false },
    ];
    let lx = width - padX;
    for (let i = legendItems.length - 1; i >= 0; i--) {
      const item = legendItems[i];
      const textW = item.label.length * 6.1 + 18;
      lx -= textW;
      if (item.diamond) {
        out.push(
          `<rect x="${lx}" y="23" width="8" height="8" rx="1.5" fill="${item.color}" transform="rotate(45 ${lx + 4} 27)" />`
        );
      } else {
        out.push(`<circle cx="${lx + 4}" cy="27" r="4.2" fill="${item.color}" />`);
      }
      out.push(
        `<text x="${lx + 13}" y="31" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-size="10.5" fill="${PALETTE.textSecondary}">${escXml(
          item.label
        )}</text>`
      );
      lx -= 10;
    }
  }

  // Main timeline card frame
  const cardY = headerH;
  const cardH = hotspotH + axisH + bodyH;
  out.push(
    `<rect x="${padX}" y="${cardY}" width="${width - padX * 2}" height="${cardH}" rx="10" fill="${PALETTE.surface}" stroke="${PALETTE.border}" stroke-width="1" />`
  );

  // Hotspot convergence row
  const hsY = cardY;
  out.push(
    `<rect x="${padX}" y="${hsY}" width="${width - padX * 2}" height="${hotspotH}" rx="10" fill="${PALETTE.bg}" />`
  );
  out.push(
    `<rect x="${padX}" y="${hsY + hotspotH - 10}" width="${width - padX * 2}" height="10" fill="${PALETTE.bg}" />`
  );
  out.push(
    `<text x="${padX + 12}" y="${hsY + 23}" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-size="10.5" font-weight="600" letter-spacing="0.6" fill="${PALETTE.textSecondary}">CONVERGENCE · 7D TIDE</text>`
  );

  const maxScore = Math.max(12, ...hotspots.map((h) => h.score));
  for (const h of hotspots) {
    if (h.pinCount === 0) continue;
    const x1 = xAt(h.startUtc.getTime());
    const x2 = xAt(h.endUtc.getTime());
    const bw = Math.max(5, x2 - x1 - 1.5);
    const bh = Math.max(5, Math.round((h.score / maxScore) * (hotspotH - 10)));
    const fill =
      h.pinCount >= 3 || h.score >= maxScore * 0.72
        ? PALETTE.lunar
        : h.pinCount >= 2
          ? PALETTE.solar
          : PALETTE.borderStrong;
    out.push(
      `<rect x="${x1.toFixed(1)}" y="${(hsY + hotspotH - bh).toFixed(1)}" width="${bw.toFixed(1)}" height="${bh}" rx="2" fill="${fill}" opacity="0.88" />`
    );
  }

  // Axis row
  const axY = hsY + hotspotH;
  out.push(
    `<rect x="${padX}" y="${axY}" width="${width - padX * 2}" height="${axisH}" fill="${PALETTE.subtle}" />`
  );
  out.push(
    `<line x1="${padX}" y1="${axY}" x2="${width - padX}" y2="${axY}" stroke="${PALETTE.border}" stroke-width="1" />`
  );
  out.push(
    `<line x1="${padX}" y1="${axY + axisH}" x2="${width - padX}" y2="${axY + axisH}" stroke="${PALETTE.border}" stroke-width="1" />`
  );
  out.push(
    `<text x="${padX + 12}" y="${axY + 17}" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-size="10" font-weight="600" letter-spacing="0.5" fill="${PALETTE.textMuted}">LAYER 1 · SETUP BANDS</text>`
  );

  // Month gridlines & labels
  for (let m = 0; m < 12; m++) {
    const mx = xAt(Date.UTC(year, m, 1));
    out.push(
      `<line x1="${mx.toFixed(1)}" y1="${hsY}" x2="${mx.toFixed(1)}" y2="${cardY + cardH}" stroke="${PALETTE.border}" stroke-width="1" opacity="0.7" />`
    );
    out.push(
      `<text x="${(mx + 5).toFixed(1)}" y="${axY + 17}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10.5" fill="${PALETTE.textSecondary}">${MONTHS[m]}</text>`
    );
  }

  // Gutter vertical divider
  out.push(
    `<line x1="${trackX}" y1="${hsY}" x2="${trackX}" y2="${cardY + cardH}" stroke="${PALETTE.border}" stroke-width="1" />`
  );

  // Band rows
  const rowsStartY = axY + axisH;
  activeBands.forEach((band, idx) => {
    const ry = rowsStartY + idx * rowH;
    const midY = ry + rowH / 2;
    const st = bandStyle(band);

    if (idx > 0) {
      out.push(
        `<line x1="${padX}" y1="${ry}" x2="${width - padX}" y2="${ry}" stroke="${PALETTE.border}" stroke-width="1" />`
      );
    }

    // Gutter badge + title + subtitle
    out.push(
      `<rect x="${padX + 10}" y="${ry + 7}" width="${Math.max(44, st.badgeText.length * 6.2 + 12)}" height="15" rx="7.5" fill="${st.fill}" />`
    );
    out.push(
      `<text x="${padX + 16}" y="${ry + 17.5}" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-size="9.5" font-weight="600" fill="${st.badgeFg}">${escXml(
        st.badgeText
      )}</text>`
    );
    out.push(
      `<text x="${padX + 10}" y="${ry + 33}" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-size="11.5" font-weight="600" fill="${PALETTE.textPrimary}">${escXml(
        truncate(band.title, 31)
      )}</text>`
    );
    out.push(
      `<text x="${padX + 10}" y="${ry + 46}" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-size="9.5" fill="${PALETTE.textMuted}">${escXml(
        truncate(band.subtitle, 37)
      )}</text>`
    );

    // Layer 1 setup span bar
    const sx1 = xAt(band.startUtc.getTime());
    const sx2 = xAt(band.endUtc.getTime());
    const sw = Math.max(8, sx2 - sx1);
    const dash = band.kind === 'transit_setup' ? ' stroke-dasharray="4 3"' : '';
    out.push(
      `<rect x="${sx1.toFixed(1)}" y="${(midY - 8).toFixed(1)}" width="${sw.toFixed(1)}" height="16" rx="8" fill="${st.fill}" stroke="${st.stroke}" stroke-opacity="0.35" stroke-width="1"${dash} />`
    );

    // Retrograde triple-hit pass arcs for this band
    const bandPgs = passGroups.filter((pg) => pg.bandId === band.id);
    for (const pg of bandPgs) {
      const px1 = xAt(pg.startUtc.getTime());
      const px2 = xAt(pg.endUtc.getTime());
      if (px2 - px1 > 8) {
        out.push(
          `<line x1="${px1.toFixed(1)}" y1="${midY.toFixed(1)}" x2="${px2.toFixed(1)}" y2="${midY.toFixed(1)}" stroke="${PALETTE.tide}" stroke-width="1.8" stroke-dasharray="4 3" opacity="0.75" />`
        );
      }
    }

    // Layer 2 capsules + pins
    const bandPins = pinsByBand.get(band.id) ?? [];
    for (const pin of bandPins) {
      const color = pinColor(pin);
      const wx1 = xAt(pin.startUtc.getTime());
      const wx2 = xAt(pin.endUtc.getTime());
      const ww = Math.max(4, wx2 - wx1);
      const px = xAt(pin.exactUtc.getTime());
      const isDiamond =
        pin.category === 'release_activation' ||
        pin.category === 'eclipse_hit' ||
        pin.category === 'outer_station' ||
        pin.category === 'transit_conjunction';
      const isStarred = Boolean(annotations[pin.id]?.starred);

      // Orb window capsule
      out.push(
        `<rect x="${wx1.toFixed(1)}" y="${(midY - 4.5).toFixed(1)}" width="${ww.toFixed(1)}" height="9" rx="4.5" fill="${color}" opacity="0.26" />`
      );

      // Peak pin
      if (isDiamond) {
        out.push(
          `<rect x="${(px - 5.2).toFixed(1)}" y="${(midY - 5.2).toFixed(1)}" width="10.4" height="10.4" rx="1.8" fill="${color}" stroke="${PALETTE.surface}" stroke-width="1.8" transform="rotate(45 ${px.toFixed(1)} ${midY.toFixed(1)})" />`
        );
      } else {
        out.push(
          `<circle cx="${px.toFixed(1)}" cy="${midY.toFixed(1)}" r="5.8" fill="${color}" stroke="${PALETTE.surface}" stroke-width="1.8" />`
        );
      }

      if (isStarred) {
        out.push(
          `<circle cx="${(px + 5.5).toFixed(1)}" cy="${(midY - 5.5).toFixed(1)}" r="2.8" fill="${PALETTE.solar}" stroke="${PALETTE.surface}" stroke-width="1" />`
        );
      }

      // Micro glyph label below pin
      const glyph =
        pin.triggerBody === 'eclipse'
          ? pin.eclipseKind?.startsWith('lunar')
            ? '●L'
            : '◉S'
          : BODY_META[pin.triggerBody].glyph;
      const passTag =
        pin.passIndex && pin.passTotal
          ? ` ${pin.passIndex}/${pin.passTotal}${pin.isRetrograde ? 'Rx' : ''}`
          : '';
      out.push(
        `<text x="${px.toFixed(1)}" y="${(midY + 19).toFixed(1)}" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="9" font-weight="600" fill="${PALETTE.textSecondary}">${escXml(
          `${glyph}${passTag}`
        )}</text>`
      );
    }
  });

  // Footer caption
  out.push(
    `<text x="${padX}" y="${totalH - 12}" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" font-size="10" fill="${PALETTE.textMuted}">High Tide — Dynamic Pattern &amp; Trigger Timeline · ${pins.length} trigger peaks across ${activeBands.length} active setup bands</text>`
  );

  out.push('</svg>');
  return out.join('\n');
}

/**
 * Renders the color timeline SVG onto an offscreen 2x Retina canvas and downloads as PNG.
 */
export async function downloadTimelinePng(
  svgMarkup: string,
  filename: string
): Promise<void> {
  const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = reject;
      image.src = url;
    });

    const scale = 2;
    const canvas = document.createElement('canvas');
    canvas.width = img.width * scale;
    canvas.height = img.height * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0);

    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/png')
    );
    if (!pngBlob) throw new Error('PNG encoding failed');

    const pngUrl = URL.createObjectURL(pngBlob);
    const a = document.createElement('a');
    a.href = pngUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(pngUrl);
  } finally {
    URL.revokeObjectURL(url);
  }
}
