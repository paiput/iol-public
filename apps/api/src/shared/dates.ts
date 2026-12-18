// Argentina has not observed daylight saving time since 2009, so a fixed offset is safe.
const BUENOS_AIRES_UTC_OFFSET = "-03:00";
const BUENOS_AIRES_TIME_ZONE = "America/Argentina/Buenos_Aires";
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

const isoDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: BUENOS_AIRES_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function currentBuenosAiresDate(): string {
  return isoDateFormatter.format(new Date());
}

export function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  return new Date(date.getTime() + days * MILLISECONDS_PER_DAY).toISOString().slice(0, 10);
}

export function buenosAiresDateTimeToIso(localDateTime: string): string {
  const timestamp = Date.parse(`${localDateTime}${BUENOS_AIRES_UTC_OFFSET}`);
  if (Number.isNaN(timestamp)) {
    throw new RangeError(`Invalid Buenos Aires date time: ${localDateTime}`);
  }
  return new Date(timestamp).toISOString();
}

export function extractIsoDate(localDateTime: string): string {
  return localDateTime.slice(0, 10);
}
