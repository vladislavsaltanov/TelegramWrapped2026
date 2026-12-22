export interface LocalTimeParts {
  /** Local calendar year in the configured time zone. */
  year: number;
  /** Local "YYYY-MM-DD" date in the configured time zone. */
  dayKey: string;
  /** Local "MM-DD" key used by yearly aggregates. */
  monthDay: string;
  /** Local hour, 0..23. */
  hour: number;
  /** Local weekday, 0 = Sunday .. 6 = Saturday. */
  weekday: number;
}

const WEEKDAYS: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

const BUCKET_SECONDS = 15 * 60;

export class LocalTimeBucketer {
  readonly tz: string;
  private readonly formatter: Intl.DateTimeFormat;
  private readonly cache = new Map<number, LocalTimeParts>();
  private readonly dayKeys = new Map<string, string>();
  private readonly monthDays = new Map<string, string>();

  constructor(tz: string) {
    this.tz = tz;
    this.formatter = makeFormatter(tz);
  }

  get(seconds: number): LocalTimeParts {
    // Time zone lookup is cached per 15-minute UTC interval. IANA offsets and
    // DST transitions fall on 15-minute boundaries, so every timestamp in a
    // bucket has the same local year, day, hour and weekday.
    const bucket = Math.floor(seconds / BUCKET_SECONDS);
    const cached = this.cache.get(bucket);
    if (cached !== undefined) return cached;

    const parts = this.formatter.formatToParts(new Date(seconds * 1000));
    let year = 0;
    let month = "";
    let day = "";
    let hour = 0;
    let weekday = 0;
    for (const part of parts) {
      if (part.type === "year") year = Number(part.value);
      else if (part.type === "month") month = part.value;
      else if (part.type === "day") day = part.value;
      else if (part.type === "hour") hour = Number(part.value);
      else if (part.type === "weekday") weekday = WEEKDAYS[part.value] ?? 0;
    }
    const rawDayKey = `${year}-${month}-${day}`;
    const rawMonthDay = `${month}-${day}`;
    let dayKey = this.dayKeys.get(rawDayKey);
    if (dayKey === undefined) {
      dayKey = rawDayKey;
      this.dayKeys.set(dayKey, dayKey);
    }
    let monthDay = this.monthDays.get(rawMonthDay);
    if (monthDay === undefined) {
      monthDay = rawMonthDay;
      this.monthDays.set(monthDay, monthDay);
    }
    const local: LocalTimeParts = {
      year,
      dayKey,
      monthDay,
      hour,
      weekday,
    };
    this.cache.set(bucket, local);
    return local;
  }
}

function makeFormatter(tz: string): Intl.DateTimeFormat {
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hourCycle: "h23",
      weekday: "short",
    });
  } catch {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hourCycle: "h23",
      weekday: "short",
    });
  }
}
