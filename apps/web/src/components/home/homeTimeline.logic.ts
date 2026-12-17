// Merges classes, deadlines, library loans and Frontier reviews into the Home timeline: what already happened
// today, then upcoming days. Pure, so the day grouping and countdowns are testable.

export type TimelineKind = "lecture" | "deadline" | "exam" | "library" | "study";

export interface TimelineEvent {
  readonly id: string;
  readonly kind: TimelineKind;
  readonly at: Date;
  readonly end?: Date;
  readonly allDay?: boolean;
  readonly title: string;
  readonly detail?: string;
  readonly href?: string;
  /** Shown instead of the countdown, e.g. how many reviews a study block holds. */
  readonly badge?: string;
}

export interface TimelineDay {
  readonly key: string;
  readonly date: Date;
  /** 0 is today. */
  readonly offset: number;
  readonly events: ReadonlyArray<TimelineEvent>;
}

export interface Timeline {
  readonly earlier: ReadonlyArray<TimelineEvent>;
  readonly days: ReadonlyArray<TimelineDay>;
}

const DAY_MS = 86_400_000;

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function dayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function dayOffset(date: Date, now: Date): number {
  return Math.round((startOfDay(date).getTime() - startOfDay(now).getTime()) / DAY_MS);
}

/** An event is over once it ended (classes) or its moment passed. */
function isPast(event: TimelineEvent, now: Date): boolean {
  if (event.allDay) return startOfDay(event.at) < startOfDay(now);
  return (event.end ?? event.at).getTime() <= now.getTime();
}

export function buildTimeline(
  events: ReadonlyArray<TimelineEvent>,
  now: Date,
  horizonDays: number,
): Timeline {
  const sorted = [...events].toSorted(
    (a, b) => a.at.getTime() - b.at.getTime() || Number(b.allDay ?? 0) - Number(a.allDay ?? 0),
  );
  const earlier = sorted.filter((e) => dayOffset(e.at, now) === 0 && isPast(e, now));
  const days = new Map<string, { date: Date; offset: number; events: TimelineEvent[] }>();
  for (const event of sorted) {
    const offset = dayOffset(event.at, now);
    if (offset < 0 || offset >= horizonDays || isPast(event, now)) continue;
    const key = dayKey(event.at);
    const day = days.get(key) ?? { date: startOfDay(event.at), offset, events: [] };
    day.events.push(event);
    days.set(key, day);
  }
  return {
    earlier,
    days: [...days.entries()].map(([key, day]) => ({ key, ...day })),
  };
}

/** "2h", "30h", "4d"; hot under 48 hours, the window in which a deadline needs planning. */
export function countdown(at: Date, now: Date): { readonly label: string; readonly hot: boolean } {
  const ms = Math.max(0, at.getTime() - now.getTime());
  const hours = ms / 3_600_000;
  const label =
    hours < 1
      ? `${Math.max(1, Math.round(ms / 60_000))}m`
      : hours < 48
        ? `${Math.round(hours)}h`
        : `${Math.round(hours / 24)}d`;
  return { label, hot: hours < 48 };
}

/** Kinds per day for the week strip, in a stable order. */
export function weekKinds(
  events: ReadonlyArray<TimelineEvent>,
  now: Date,
  days: number,
): ReadonlyArray<{ readonly date: Date; readonly kinds: ReadonlyArray<TimelineKind> }> {
  const order: TimelineKind[] = ["exam", "deadline", "study", "lecture", "library"];
  return Array.from({ length: days }, (_, i) => {
    const date = new Date(startOfDay(now).getTime() + i * DAY_MS);
    const kinds = new Set(events.filter((e) => dayOffset(e.at, now) === i).map((e) => e.kind));
    return { date, kinds: order.filter((k) => kinds.has(k)) };
  });
}

export function greetingPart(now: Date): "morning" | "afternoon" | "evening" | "night" {
  const h = now.getHours();
  if (h < 5) return "night";
  if (h < 12) return "morning";
  if (h < 18) return "afternoon";
  return "evening";
}

export interface ThbClass {
  readonly start: string;
  readonly end: string;
  readonly kind: string;
  readonly title: string;
  readonly room: string;
}
export interface ThbDeadline {
  readonly id: number;
  readonly name: string;
  readonly course: string;
  readonly due: string;
  readonly done: boolean;
  readonly url: string;
}
export interface ThbLoan {
  readonly nr: string;
  readonly title: string;
  readonly due: string;
}

const EXAM = /klausur|prüfung|exam/i;

export function thbEvents(input: {
  readonly classes: ReadonlyArray<ThbClass>;
  readonly deadlines: ReadonlyArray<ThbDeadline>;
  readonly loans: ReadonlyArray<ThbLoan>;
}): TimelineEvent[] {
  return [
    ...input.classes.map((c) => ({
      id: `class:${c.start}:${c.title}`,
      kind: EXAM.test(c.title) || c.kind === "P" ? ("exam" as const) : ("lecture" as const),
      at: new Date(c.start),
      end: new Date(c.end),
      title: c.title,
      detail: c.room,
    })),
    ...input.deadlines
      .filter((d) => !d.done)
      .map((d) => ({
        id: `deadline:${d.id}`,
        kind: EXAM.test(d.name) ? ("exam" as const) : ("deadline" as const),
        at: new Date(d.due),
        title: d.name,
        detail: d.course,
        href: d.url,
      })),
    ...input.loans.map((l) => ({
      id: `loan:${l.nr}`,
      kind: "library" as const,
      at: new Date(l.due),
      allDay: true,
      title: l.title,
    })),
  ];
}

export interface FrontierSubject {
  readonly id: string;
  readonly name: string;
  /** Reviews due today, overdue included. */
  readonly due: number;
  /** Today's queue by task kind: review, lesson, check. */
  readonly tasks: Readonly<Record<string, number>>;
  /** Dates (YYYY-MM-DD) on which a not-yet-due review falls due. */
  readonly upcoming: ReadonlyArray<string>;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Today's queue per subject, then one block per subject and day a review falls due. */
export function frontierEvents(
  subjects: ReadonlyArray<FrontierSubject>,
  frontierUrl: string,
  now: Date,
): TimelineEvent[] {
  const link = (id: string, review: boolean) =>
    new URL(`#/c/${encodeURIComponent(id)}${review ? "/review" : ""}`, frontierUrl).href;
  return subjects.flatMap((s) => {
    const today = Object.entries(s.tasks);
    const total = today.reduce((n, [, c]) => n + c, 0);
    const byDay = new Map<string, number>();
    for (const d of s.upcoming) byDay.set(d, (byDay.get(d) ?? 0) + 1);
    return [
      ...(total > 0
        ? [
            {
              id: `study:${s.id}:today`,
              kind: "study" as const,
              at: startOfDay(now),
              allDay: true,
              title: s.name,
              detail: today.map(([kind, c]) => plural(c, kind)).join(" · "),
              href: link(s.id, s.due > 0),
              badge: String(total),
            },
          ]
        : []),
      ...[...byDay].map(([day, count]) => {
        const [y = 0, m = 1, d = 1] = day.split("-").map(Number);
        return {
          id: `study:${s.id}:${day}`,
          kind: "study" as const,
          at: new Date(y, m - 1, d),
          allDay: true,
          title: s.name,
          detail: plural(count, "review"),
          href: link(s.id, false),
          badge: String(count),
        };
      }),
    ];
  });
}
