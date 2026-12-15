const formatters = new Map<string, Intl.DateTimeFormat>();

/** The calendar day ("YYYY-MM-DD") that `now` falls on in `timeZone`. */
export function localDate(timeZone: string, now: Date = new Date()): string {
  let fmt = formatters.get(timeZone);
  if (!fmt) {
    // en-CA formats dates as YYYY-MM-DD.
    fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    formatters.set(timeZone, fmt);
  }
  return fmt.format(now);
}
