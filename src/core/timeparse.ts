const UNITS: Record<string, number> = {
  minute: 60e3, minutes: 60e3, min: 60e3, mins: 60e3, menit: 60e3,
  hour: 3600e3, hours: 3600e3, hr: 3600e3, hrs: 3600e3, jam: 3600e3,
  day: 86400e3, days: 86400e3, hari: 86400e3,
  week: 7 * 86400e3, weeks: 7 * 86400e3, minggu: 7 * 86400e3,
  month: 30 * 86400e3, months: 30 * 86400e3, bulan: 30 * 86400e3,
  year: 365 * 86400e3, years: 365 * 86400e3, yr: 365 * 86400e3, yrs: 365 * 86400e3, tahun: 365 * 86400e3,
};

/**
 * Parse a localized relative "listed ... ago" phrase (EN + ID) into an epoch estimate.
 * Returns undefined when the text is not recognised: we never guess.
 */
export function parseRelativeListed(text: string, now = Date.now()): number | undefined {
  const t = text.toLowerCase();
  if (/\b(just now|baru saja)\b/.test(t)) return now;
  if (/\b(yesterday|kemarin)\b/.test(t)) return now - 86400e3;
  // "3 jam", "an hour", "sejam"/"seminggu" (Indonesian "se" = one, glued to the unit)
  const m = /(?:(\d+)\s*|\b(an?)\s+|\b(se)(?=(?:menit|jam|hari|minggu|bulan|tahun)\b))(minutes?|mins?|menit|hours?|hrs?|hr|jam|days?|hari|weeks?|minggu|months?|bulan|years?|yrs?|yr|tahun)\b/.exec(t);
  if (!m) return undefined;
  const n = m[1] ? parseInt(m[1], 10) : 1;
  const ms = UNITS[m[4]];
  return ms ? now - n * ms : undefined;
}

export const WINDOW_MS = { '1h': 3600e3, '6h': 6 * 3600e3, '12h': 12 * 3600e3, '24h': 86400e3, '3d': 3 * 86400e3, '7d': 7 * 86400e3 } as const;
