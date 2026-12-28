import type { ChartRecord, EventAnnotation, TriggerPin } from '../../types/astro';
import { formatDegree, formatOrb } from '../astro/constants';

function formatIcsDateOnly(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

function formatIcsTimestampUtc(date: Date): string {
  return (
    formatIcsDateOnly(date) +
    'T' +
    String(date.getUTCHours()).padStart(2, '0') +
    String(date.getUTCMinutes()).padStart(2, '0') +
    String(date.getUTCSeconds()).padStart(2, '0') +
    'Z'
  );
}

function escapeIcsText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function foldLine(line: string): string {
  const maxLen = 72;
  if (line.length <= maxLen) return line;
  const chunks: string[] = [];
  let i = 0;
  while (i < line.length) {
    chunks.push((i === 0 ? '' : ' ') + line.slice(i, i + (i === 0 ? maxLen : maxLen - 1)));
    i += i === 0 ? maxLen : maxLen - 1;
  }
  return chunks.join('\r\n');
}

function formatFriendlyUtc(d: Date): string {
  return d.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

function formatFriendlyLocal(d: Date): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'short',
    }).format(d);
  } catch {
    return formatFriendlyUtc(d);
  }
}

/**
 * Generates an RFC 5545 .ics calendar file containing all-day orb window events
 * for the selected peak trigger pins.
 */
export function generateCuratedIcs(
  chart: ChartRecord,
  year: number,
  pins: TriggerPin[],
  annotations: Record<string, EventAnnotation>
): string {
  const nowStamp = formatIcsTimestampUtc(new Date());
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//High Tide//Dynamic Pattern & Trigger Timeline//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    foldLine(`X-WR-CALNAME:${escapeIcsText(`High Tide · ${chart.name} (${year})`)}`),
  ];

  const sorted = [...pins].sort((a, b) => a.exactUtc.getTime() - b.exactUtc.getTime());

  for (const pin of sorted) {
    // All-day orb window: DTSTART = start day, DTEND = day AFTER endUtc (exclusive per RFC 5545)
    const dtStart = formatIcsDateOnly(pin.startUtc);
    const endExclusive = new Date(pin.endUtc.getTime() + 86_400_000);
    const dtEnd = formatIcsDateOnly(endExclusive);

    const passSuffix =
      pin.passIndex && pin.passTotal
        ? ` [Pass ${pin.passIndex}/${pin.passTotal}${pin.isRetrograde ? ' Rx' : ''}]`
        : pin.isStation
          ? ` [Station ${pin.isStation === 'rx' ? 'Rx' : 'Direct'}]`
          : '';

    const summary = `High Tide (${chart.name}): ${pin.shortLabel}${passSuffix}`;
    const note = annotations[pin.id]?.note?.trim();

    const descParts: string[] = [
      pin.headline,
      '',
      `Exact Peak (UTC): ${formatFriendlyUtc(pin.exactUtc)}`,
      `Exact Peak (Local): ${formatFriendlyLocal(pin.exactUtc)}`,
      `Orb Window: ${pin.startUtc.toISOString().slice(0, 10)} → ${pin.endUtc.toISOString().slice(0, 10)}`,
      `Tightest Orb: ${formatOrb(pin.tightestOrb)}${pin.compositeOrb !== undefined ? ` (Composite avg ${formatOrb(pin.compositeOrb)})` : ''}`,
    ];

    if (pin.passIndex && pin.passTotal) {
      descParts.push(
        `Retrograde Arc: Pass ${pin.passIndex} of ${pin.passTotal}${pin.isRetrograde ? ' (Retrograde pivot)' : ''}`
      );
    }
    if (pin.releaseDegree !== undefined) {
      descParts.push(`Release / Empty-Leg Point: ${formatDegree(pin.releaseDegree)}`);
    }
    if (pin.houseContext) {
      descParts.push(`Chart Context: ${pin.houseContext}`);
    }
    if (pin.legDetails.length > 0) {
      descParts.push('', 'Geometry:', ...pin.legDetails.map((l) => `- ${l}`));
    }
    if (pin.uncertain) {
      descParts.push('', 'Note: Birth time is approximate/unknown — verify angle/Moon precision.');
    }
    if (note) {
      descParts.push('', `Personal Note: ${note}`);
    }

    const uid = `${pin.id.replace(/[^a-zA-Z0-9.-]/g, '_')}@hightide.local`;

    lines.push(
      'BEGIN:VEVENT',
      foldLine(`UID:${uid}`),
      `DTSTAMP:${nowStamp}`,
      `DTSTART;VALUE=DATE:${dtStart}`,
      `DTEND;VALUE=DATE:${dtEnd}`,
      foldLine(`SUMMARY:${escapeIcsText(summary)}`),
      foldLine(`DESCRIPTION:${escapeIcsText(descParts.join('\n'))}`),
      'TRANSP:TRANSPARENT',
      'END:VEVENT'
    );
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

export function triggerDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
