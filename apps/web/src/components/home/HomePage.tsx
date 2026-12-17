// Home: a briefing for the day. Left, a week timeline of classes, deadlines and loans
// (thb-dashboard) and Frontier reviews; right, what needs you, open merge and pull requests on
// every forge, and agents at work.
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { PullRequestListInput } from "@t3tools/contracts";
import { Link, useNavigate } from "@tanstack/react-router";
import { msg, T, useGT, useLocale, useMessages, Var } from "gt-react";
import * as Schema from "effect/Schema";
import { ChevronRightIcon, ExternalLinkIcon, SettingsIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { isElectron } from "../../env";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { usePrimarySettings } from "../../hooks/useSettings";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import { cn } from "../../lib/utils";
import { getSourceControlPresentationForKind } from "../../sourceControlPresentation";
import { useProjects, useVisibleThreadShells } from "../../state/entities";
import { useConnectedEnvironmentIds } from "../../state/environments";
import { usePullRequestList } from "../../state/pullRequests";
import { buildThreadRouteParams } from "../../threadRoutes";
import { resolveHour12 } from "../../timestampFormat";
import { pullRequestChecksStatePresentation } from "../pullRequest/pullRequestPresentation";
import { readPullRequestListPreferences } from "../pullRequest/pullRequestListPreferences";
import {
  resolveThreadStatusPill,
  resolveWorkingStartedAt,
  type ThreadStatusPill,
} from "../Sidebar.logic";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { ScrollArea } from "../ui/scroll-area";
import { SidebarInset } from "../ui/sidebar";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { type HomeSources, type Loaded, useFrontier, useHomeSources, useThb } from "./homeSources";
import {
  buildTimeline,
  countdown,
  frontierEvents,
  greetingPart,
  thbEvents,
  type TimelineEvent,
  type TimelineKind,
  weekKinds,
} from "./homeTimeline.logic";

const HORIZON_DAYS = 7;
const REVIEW_LIMIT = 30;
const REVIEW_PREVIEW = 8;
const INVOLVEMENTS = ["authored", "reviewing"] as const;
type ReviewFilter = "mine" | (typeof INVOLVEMENTS)[number];
const KINDS = ["lecture", "deadline", "exam", "study", "library"] as const satisfies TimelineKind[];
const COLLAPSED_KEY = "t3code.home.collapsed";
const Collapsed = Schema.Array(Schema.String);
const NONE_COLLAPSED: ReadonlyArray<string> = [];

const KIND_STYLE: Record<TimelineKind, { letter: string; className: string; dot: string }> = {
  lecture: { letter: "L", className: "bg-info/15 text-info-foreground", dot: "bg-info" },
  deadline: { letter: "D", className: "bg-warning/15 text-warning-foreground", dot: "bg-warning" },
  exam: {
    letter: "E",
    className: "bg-destructive/15 text-destructive-foreground",
    dot: "bg-destructive",
  },
  study: { letter: "S", className: "bg-success/15 text-success-foreground", dot: "bg-success" },
  library: { letter: "B", className: "bg-primary/15 text-primary", dot: "bg-primary" },
};

// The same msg() keys resolveThreadStatusPill returns, so the match holds in every language.
const NEEDS_YOU = new Set<string>([
  msg("Pending Approval"),
  msg("Needs you"),
  msg("Awaiting Input"),
  msg("Failed"),
  msg("Plan Ready"),
]);
const MOVING = new Set<string>([msg("Working"), msg("Connecting")]);

const glass =
  "rounded-xl border border-border/80 bg-card/60 shadow-lg shadow-black/10 backdrop-blur-md";

function useNow(intervalMs: number): Date {
  const [now, setNow] = useState(() => new Date());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- ticks the clock that moves the "now" line and countdowns
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

export function HomePage() {
  const gt = useGT();
  const now = useNow(30_000);
  const [sources, setSources] = useHomeSources();
  const thb = useThb(sources);
  const frontier = useFrontier(sources);

  const threads = useVisibleThreadShells();
  const m = useMessages();
  const withStatus = threads
    .filter((t) => t.archivedAt === null)
    .map((thread) => ({ thread, pill: resolveThreadStatusPill({ thread }) }));
  const needsYou = withStatus.filter(
    (t): t is { thread: EnvironmentThreadShell; pill: ThreadStatusPill } =>
      t.pill !== null && NEEDS_YOU.has(t.pill.label),
  );
  const moving = withStatus.filter((t) => t.pill !== null && MOVING.has(t.pill.label));

  const [kinds, setKinds] = useState<ReadonlyArray<TimelineKind>>([]);
  const [day, setDay] = useState<number | null>(null);
  const events = [
    ...(thb.status === "ready" ? thbEvents(thb.data) : []),
    ...(frontier.status === "ready" ? frontierEvents(frontier.data, sources.frontierUrl, now) : []),
  ];
  const studyDue = frontier.status === "ready" ? frontier.data.reduce((n, s) => n + s.due, 0) : 0;
  const upcoming = buildTimeline(events, now, HORIZON_DAYS).days.flatMap((d) => d.events);
  const next = upcoming.find((e) => e.kind !== "lecture" && e.kind !== "study");
  const nextClass = upcoming.find((e) => e.kind === "lecture");
  const timeline = buildTimeline(
    events.filter((e) => kinds.length === 0 || kinds.includes(e.kind)),
    now,
    HORIZON_DAYS,
  );
  const days = day === null ? timeline.days : timeline.days.filter((d) => d.offset === day);
  const showToday = day === null || day === 0;

  return (
    <SidebarInset
      {...workspaceAreaProps("home", 1, gt({ context: "the home screen" })`Home`)}
      role="main"
      className="relative h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(700px 320px at 78% 0%, color-mix(in srgb, var(--primary) 16%, transparent), transparent 70%), radial-gradient(600px 320px at 20% 100%, color-mix(in srgb, var(--primary) 8%, transparent), transparent 70%)",
        }}
      />
      <WorkspacePageHeader electron={isElectron} className="relative">
        <span className="text-sm font-medium">
          <T context="the home screen">Home</T>
        </span>
        <span className="flex-1" />
        <SyncChip thb={thb} now={now} />
        {moving.length > 0 ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground">
            <span className="size-1.5 rounded-full bg-success" />
            <T>
              <Var>{moving.length}</Var> working
            </T>
          </span>
        ) : null}
        <SourcesButton sources={sources} onChange={setSources} />
      </WorkspacePageHeader>
      <ScrollArea className="relative min-h-0 flex-1">
        <div className="mx-auto max-w-6xl px-8 py-6">
          <Greeting now={now} />
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            <Summary
              needs={needsYou.length}
              next={next}
              nextClass={nextClass}
              studyDue={studyDue}
              now={now}
            />
          </p>
          <div className="mt-8 flex flex-col gap-10 lg:flex-row">
            <div
              className="w-full shrink-0 lg:w-112"
              style={{
                ["--home-timeline-row" as string]: "4rem 1.125rem minmax(0, 1fr) 2.75rem",
              }}
            >
              <Section id="schedule" label={gt`This week`}>
                {events.length > 0 ? (
                  <>
                    <WeekStrip
                      events={events}
                      now={now}
                      selected={day}
                      onSelect={(offset) => setDay((d) => (d === offset ? null : offset))}
                    />
                    <KindFilter events={events} value={kinds} onChange={setKinds} />
                    <div className="-mx-2 mt-3">
                      {showToday ? <EarlierToday events={timeline.earlier} /> : null}
                      {showToday ? <NowLine now={now} /> : null}
                      {days.map((d) => (
                        <div key={d.key}>
                          {d.offset > 0 ? <DayHeading date={d.date} offset={d.offset} /> : null}
                          {d.events.map((event) => (
                            <TimelineRow key={event.id} event={event} now={now} />
                          ))}
                        </div>
                      ))}
                    </div>
                    {days.length === 0 ? (
                      <p className="py-3 text-sm text-muted-foreground">
                        <T>Nothing scheduled here.</T>
                      </p>
                    ) : null}
                  </>
                ) : null}
                {thb.status !== "ready" ? (
                  <SourceState
                    state={thb}
                    name="thb-dashboard"
                    off={
                      <T>
                        Add your thb-dashboard token under Sources to see classes and deadlines.
                      </T>
                    }
                  />
                ) : null}
                {frontier.status !== "ready" ? (
                  <SourceState
                    state={frontier}
                    name="Frontier"
                    off={<T>Set the Frontier address under Sources.</T>}
                  />
                ) : null}
              </Section>
            </div>

            <div
              className="min-w-0 flex-1"
              style={{
                ["--home-list-row" as string]:
                  "0.875rem 3.25rem minmax(0, 1fr) 5.25rem 7.5rem 1.75rem",
              }}
            >
              <Section id="needs" label={gt`Needs you`} count={needsYou.length}>
                {needsYou.length === 0 ? (
                  <div className={cn(glass, "p-0.5")}>
                    <p className="grid grid-cols-(--home-list-row) items-center gap-2.5 px-3 py-1.5 text-sm text-muted-foreground">
                      <span className="size-1.5 justify-self-center rounded-full bg-success" />
                      <span className="col-span-5">
                        <T>Nothing needs you.</T>
                      </span>
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {needsYou.map(({ thread, pill }) => (
                      <ThreadCard
                        key={`${thread.environmentId}:${thread.id}`}
                        thread={thread}
                        pill={pill}
                        label={m(pill.label)}
                        now={now}
                      />
                    ))}
                  </div>
                )}
              </Section>

              <ReviewList />

              {moving.length > 0 ? (
                <Section id="moving" label={gt`Moving`} count={moving.length}>
                  <div className={cn(glass, "p-0.5")}>
                    {moving.map(({ thread }) => (
                      <MovingRow
                        key={`${thread.environmentId}:${thread.id}`}
                        thread={thread}
                        now={now}
                      />
                    ))}
                  </div>
                </Section>
              ) : null}
            </div>
          </div>
        </div>
      </ScrollArea>
    </SidebarInset>
  );
}

function useClock(): (at: Date, withWeekday?: boolean) => string {
  const locale = useLocale();
  const hour12 = usePrimarySettings((settings) => resolveHour12(settings.timestampFormat));
  return (at, withWeekday = false) =>
    at.toLocaleString(locale, {
      ...(withWeekday ? { weekday: "short" } : {}),
      hour: "2-digit",
      minute: "2-digit",
      hour12,
    });
}

function Greeting({ now }: { now: Date }) {
  const locale = useLocale();
  const part = greetingPart(now);
  const date = now.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "short" });
  return (
    <h1 className="text-3xl font-light leading-tight tracking-tight">
      {part === "morning" ? (
        <T>Good morning</T>
      ) : part === "afternoon" ? (
        <T>Good afternoon</T>
      ) : part === "evening" ? (
        <T>Good evening</T>
      ) : (
        <T>Up late</T>
      )}
      <br />
      <span className="text-muted-foreground">{date}</span>
    </h1>
  );
}

function Summary({
  needs,
  next,
  nextClass,
  studyDue,
  now,
}: {
  needs: number;
  next: TimelineEvent | undefined;
  nextClass: TimelineEvent | undefined;
  studyDue: number;
  now: Date;
}) {
  const clock = useClock();
  return (
    <>
      {needs === 0 ? (
        <T>Nothing needs you right now.</T>
      ) : needs === 1 ? (
        <T>One thing needs you.</T>
      ) : (
        <T>
          <Var>{needs}</Var> things need you.
        </T>
      )}{" "}
      {next ? (
        <T>
          Next up: <Var>{next.title}</Var>, <Var>{countdown(next.at, now).label}</Var> left.
        </T>
      ) : null}{" "}
      {nextClass ? (
        <T>
          Next class <Var>{clock(nextClass.at, true)}</Var>.
        </T>
      ) : null}{" "}
      {studyDue > 0 ? (
        <T>
          <Var>{studyDue}</Var> reviews due in Frontier.
        </T>
      ) : null}
    </>
  );
}

function WeekStrip({
  events,
  now,
  selected,
  onSelect,
}: {
  events: ReadonlyArray<TimelineEvent>;
  now: Date;
  selected: number | null;
  onSelect: (offset: number) => void;
}) {
  const locale = useLocale();
  return (
    <div className="grid grid-cols-7 gap-1">
      {weekKinds(events, now, 7).map(({ date, kinds }, i) => (
        <button
          type="button"
          key={date.toISOString()}
          aria-pressed={selected === i}
          onClick={() => onSelect(i)}
          className={cn(
            "flex h-12 flex-col justify-between rounded-lg border p-1.5 text-left transition-colors hover:bg-foreground/5",
            selected === i
              ? "border-primary bg-primary/10 text-foreground"
              : i === 0
                ? "border-primary/60 text-foreground"
                : "border-border text-muted-foreground",
          )}
        >
          <span className="flex items-baseline gap-1 leading-none">
            <span className="text-sm font-medium tabular-nums">{date.getDate()}</span>
            <span className="text-3xs">
              {date.toLocaleDateString(locale, { weekday: "short" })}
            </span>
          </span>
          <span className="flex h-1.5 gap-0.5">
            {kinds.map((k) => (
              <span key={k} className={cn("size-1.5 rounded-full", KIND_STYLE[k].dot)} />
            ))}
          </span>
        </button>
      ))}
    </div>
  );
}

function KindFilter({
  events,
  value,
  onChange,
}: {
  events: ReadonlyArray<TimelineEvent>;
  value: ReadonlyArray<TimelineKind>;
  onChange: (kinds: ReadonlyArray<TimelineKind>) => void;
}) {
  const gt = useGT();
  const labels: Record<TimelineKind, string> = {
    lecture: gt`Classes`,
    deadline: gt`Deadlines`,
    exam: gt`Exams`,
    study: gt`Study`,
    library: gt`Library`,
  };
  return (
    <div role="group" aria-label={gt`Filter the timeline`} className="mt-3 flex flex-wrap gap-1">
      {KINDS.map((kind) => {
        const count = events.filter((e) => e.kind === kind).length;
        if (count === 0) return null;
        const pressed = value.includes(kind);
        return (
          <Chip
            key={kind}
            pressed={pressed}
            onClick={() => onChange(pressed ? value.filter((k) => k !== kind) : [...value, kind])}
          >
            <span className={cn("size-1.5 rounded-full", KIND_STYLE[kind].dot)} />
            {labels[kind]}
            <span className="tabular-nums opacity-60">{count}</span>
          </Chip>
        );
      })}
    </div>
  );
}

function Chip({
  pressed,
  onClick,
  children,
}: {
  pressed: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "inline-flex h-6 items-center gap-1.5 rounded-full border px-2 text-xs transition-colors",
        pressed
          ? "border-primary/60 bg-primary/15 text-foreground"
          : "border-border text-muted-foreground hover:bg-foreground/5 hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

function EarlierToday({ events }: { events: ReadonlyArray<TimelineEvent> }) {
  const [open, setOpen] = useState(false);
  if (events.length === 0) return null;
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="grid w-full grid-cols-(--home-timeline-row) items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-xs text-muted-foreground hover:bg-foreground/5"
      >
        <span className="col-span-3 flex items-center gap-1">
          <T>Earlier today</T>
          <ChevronRightIcon className={cn("size-3.5 transition-transform", open && "rotate-90")} />
        </span>
        <span className="text-center tabular-nums">
          <T>
            <Var>{events.length}</Var> done
          </T>
        </span>
      </button>
      {open ? (
        <div className="opacity-60">
          {events.map((e) => (
            <TimelineRow key={e.id} event={e} now={null} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function NowLine({ now }: { now: Date }) {
  const clock = useClock();
  return (
    <div className="my-2 grid grid-cols-(--home-timeline-row) items-center gap-1.5 px-2">
      <span className="whitespace-nowrap font-mono text-2xs tabular-nums text-primary">
        {clock(now)}
      </span>
      <span className="col-span-3 flex items-center">
        <span className="ml-1.25 size-2 shrink-0 rounded-full bg-primary" />
        <span className="h-px flex-1 bg-gradient-to-r from-primary to-transparent" />
      </span>
    </div>
  );
}

function DayHeading({ date, offset }: { date: Date; offset: number }) {
  const locale = useLocale();
  const weekday = date.toLocaleDateString(locale, { weekday: "long" });
  const day = date.toLocaleDateString(locale, { day: "numeric", month: "short" });
  return (
    <div className="mx-2 mt-4 mb-1 flex items-baseline gap-2 border-t border-border/60 pt-3">
      <span className="text-sm font-medium">{offset === 1 ? <T>Tomorrow</T> : weekday}</span>
      <span className="text-xs text-muted-foreground">{day}</span>
    </div>
  );
}

function TimelineRow({ event, now }: { event: TimelineEvent; now: Date | null }) {
  const clock = useClock();
  const style = KIND_STYLE[event.kind];
  const left = now ? countdown(event.at, now) : null;
  const time = event.allDay ? null : clock(event.at);
  const body = (
    <>
      <span className="whitespace-nowrap font-mono text-2xs tabular-nums text-muted-foreground">
        {time ?? <T>all day</T>}
      </span>
      <span
        className={cn(
          "grid size-4.5 place-items-center rounded-sm text-3xs font-semibold",
          style.className,
        )}
      >
        {style.letter}
      </span>
      <span className="flex min-w-0 items-center gap-1.5">
        <span className="min-w-0 truncate text-sm">
          {event.title}
          {event.detail ? (
            <span className="text-xs text-muted-foreground"> · {event.detail}</span>
          ) : null}
        </span>
        {event.href ? (
          <ExternalLinkIcon className="size-3.5 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" />
        ) : null}
      </span>
      {event.badge !== undefined ? (
        <span className="rounded-full border border-success/50 py-px text-center text-3xs tabular-nums text-success-foreground">
          {event.badge}
        </span>
      ) : left ? (
        <span
          className={cn(
            "rounded-full border py-px text-center text-3xs tabular-nums",
            left.hot
              ? "border-warning/60 text-warning-foreground"
              : "border-border text-muted-foreground",
          )}
        >
          {left.label}
        </span>
      ) : (
        <span />
      )}
    </>
  );
  const row =
    "group grid grid-cols-(--home-timeline-row) items-center gap-1.5 rounded-lg px-2 py-1.5";
  return event.href ? (
    <a
      href={event.href}
      target="_blank"
      rel="noreferrer noopener"
      className={cn(row, "hover:bg-foreground/5")}
    >
      {body}
    </a>
  ) : (
    <div className={row}>{body}</div>
  );
}

function Section({
  id,
  label,
  count,
  className,
  children,
}: {
  id: string;
  label: string;
  count?: number;
  className?: string;
  children: ReactNode;
}) {
  const [collapsed, setCollapsed] = useLocalStorage(COLLAPSED_KEY, NONE_COLLAPSED, Collapsed);
  const open = !collapsed.includes(id);
  return (
    <section className={cn("mt-8 first:mt-0", className)}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setCollapsed((c) => (open ? [...c, id] : c.filter((other) => other !== id)))}
        className="mb-3 flex w-full items-center gap-1.5 text-2xs uppercase tracking-wider text-muted-foreground hover:text-foreground"
      >
        <span>
          {label}
          {count !== undefined ? ` · ${count}` : ""}
        </span>
        <span className="h-px flex-1 bg-border/60" />
        <ChevronRightIcon className={cn("size-3.5 transition-transform", open && "rotate-90")} />
      </button>
      {open ? children : null}
    </section>
  );
}

function useProjectTitle(thread: EnvironmentThreadShell): string | null {
  const projects = useProjects();
  return (
    projects.find((p) => p.environmentId === thread.environmentId && p.id === thread.projectId)
      ?.title ?? null
  );
}

function ago(iso: string | null, now: Date): string | null {
  if (iso === null) return null;
  const minutes = Math.max(0, Math.round((now.getTime() - Date.parse(iso)) / 60_000));
  return minutes < 60
    ? `${minutes}m`
    : minutes < 2880
      ? `${Math.round(minutes / 60)}h`
      : `${Math.round(minutes / 1440)}d`;
}

function ThreadCard({
  thread,
  pill,
  label,
  now,
}: {
  thread: EnvironmentThreadShell;
  pill: ThreadStatusPill;
  label: string;
  now: Date;
}) {
  const project = useProjectTitle(thread);
  const params = buildThreadRouteParams(scopeThreadRef(thread.environmentId, thread.id));
  return (
    <div className={cn(glass, "px-4 py-3")}>
      <div className="flex items-center gap-2">
        <span className={cn("size-2 shrink-0 rounded-full", pill.dotClass)} />
        <span className="min-w-0 truncate text-sm font-medium">{thread.title}</span>
        <span className="flex-1" />
        <span className={cn("text-xs", pill.colorClass)}>{label}</span>
        <span className="text-xs text-muted-foreground">
          {ago(thread.pendingUserInputAt ?? thread.updatedAt, now)}
        </span>
      </div>
      {project ? <div className="mt-1 text-xs text-muted-foreground">{project}</div> : null}
      <div className="mt-2.5 flex gap-1.5">
        <Button size="xs" render={<Link to="/$environmentId/$threadId" params={params} />}>
          <T>Open thread</T>
        </Button>
      </div>
    </div>
  );
}

function MovingRow({ thread, now }: { thread: EnvironmentThreadShell; now: Date }) {
  const project = useProjectTitle(thread);
  const params = buildThreadRouteParams(scopeThreadRef(thread.environmentId, thread.id));
  return (
    <Link
      to="/$environmentId/$threadId"
      params={params}
      className="grid grid-cols-(--home-list-row) items-center gap-2.5 rounded-lg px-3 py-1.5 text-sm hover:bg-foreground/5 [&+&]:border-t [&+&]:border-border/60"
    >
      <span className="size-1.5 animate-pulse justify-self-center rounded-full bg-info" />
      <span className="col-span-3 truncate">{thread.title}</span>
      <span className="truncate text-right text-xs text-muted-foreground">{project}</span>
      <span className="text-right text-xs tabular-nums text-muted-foreground">
        {ago(resolveWorkingStartedAt(thread), now)}
      </span>
    </Link>
  );
}

function ReviewList() {
  const gt = useGT();
  const navigate = useNavigate();
  const environmentIds = useConnectedEnvironmentIds();
  const [filter, setFilter] = useState<ReviewFilter>("mine");
  const [hosts, setHosts] = useState<ReadonlyArray<string>>([]);
  const [expanded, setExpanded] = useState(false);
  // Only what involves you: what you opened and what waits on your review, on every forge.
  const list = usePullRequestList(
    environmentIds.flatMap((environmentId) =>
      (filter === "mine" ? INVOLVEMENTS : [filter]).map((involvement) => ({
        environmentId,
        input: { state: "open", involvement, limit: REVIEW_LIMIT } satisfies PullRequestListInput,
      })),
    ),
  );
  const entries = [
    ...new Map((list.data?.entries ?? []).map((entry) => [entry.url, entry])).values(),
  ].toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const forges = [
    ...new Map(entries.map((entry) => [hostOf(entry.url), entry.provider])).entries(),
  ].toSorted(([a], [b]) => a.localeCompare(b));
  const filtered = entries.filter((e) => hosts.length === 0 || hosts.includes(hostOf(e.url)));
  const visible = expanded ? filtered : filtered.slice(0, REVIEW_PREVIEW);
  if (filter === "mine" && entries.length === 0 && !list.isPending) return null;
  const filters: ReadonlyArray<[ReviewFilter, string]> = [
    ["mine", gt`All mine`],
    ["reviewing", gt`To review`],
    ["authored", gt`Authored`],
  ];
  return (
    <Section id="review" label={gt`Review`} count={filtered.length}>
      <div
        role="group"
        aria-label={gt`Filter merge requests`}
        className="mb-3 flex flex-wrap items-center gap-1"
      >
        {filters.map(([value, label]) => (
          <Chip key={value} pressed={filter === value} onClick={() => setFilter(value)}>
            {label}
          </Chip>
        ))}
        {forges.length > 1 ? <span className="mx-1 h-4 w-px bg-border" /> : null}
        {forges.length > 1
          ? forges.map(([host, provider]) => {
              const { Icon } = getSourceControlPresentationForKind(provider);
              const pressed = hosts.includes(host);
              return (
                <Chip
                  key={host}
                  pressed={pressed}
                  onClick={() =>
                    setHosts(pressed ? hosts.filter((h) => h !== host) : [...hosts, host])
                  }
                >
                  <Icon className="size-3.5" />
                  {host}
                </Chip>
              );
            })
          : null}
      </div>
      <div className={cn(glass, "p-0.5")}>
        {list.isPending && entries.length === 0 ? (
          <div className="px-3 py-2 text-xs text-muted-foreground">
            <T>Loading…</T>
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-3 py-2 text-xs text-muted-foreground">
            <T>Nothing here.</T>
          </div>
        ) : null}
        {visible.map((entry) => {
          const { Icon } = getSourceControlPresentationForKind(entry.provider);
          const checks = entry.checksState
            ? pullRequestChecksStatePresentation(entry.checksState)
            : null;
          return (
            <button
              key={entry.url}
              type="button"
              onClick={() =>
                void navigate({
                  to: "/pull-requests",
                  search: { ...readPullRequestListPreferences(), selectedUrl: entry.url },
                })
              }
              className="grid w-full grid-cols-(--home-list-row) items-center gap-2.5 rounded-lg px-3 py-1.5 text-left text-sm hover:bg-foreground/5 [&+&]:border-t [&+&]:border-border/60"
            >
              <Icon className="size-3.5 text-muted-foreground" />
              <span className="font-mono text-xs tabular-nums text-muted-foreground">
                {entry.provider === "gitlab" ? "!" : "#"}
                {entry.number}
              </span>
              <span className="truncate">{entry.title}</span>
              <span className="flex gap-1">
                {entry.viewerReviewRequested ? (
                  <span className="rounded-full border border-info/50 px-1.5 text-2xs text-info-foreground">
                    <T>your review</T>
                  </span>
                ) : entry.isDraft ? (
                  <span className="rounded-full border border-border px-1.5 text-2xs text-muted-foreground">
                    <T>draft</T>
                  </span>
                ) : null}
              </span>
              <span className="truncate text-right text-xs text-muted-foreground">
                {entry.projectTitle}
              </span>
              <span className={cn("flex justify-end", checks?.toneClassName)}>
                {checks ? <checks.Icon aria-label={checks.label} className="size-3.5" /> : null}
              </span>
            </button>
          );
        })}
        {filtered.length > REVIEW_PREVIEW ? (
          <button
            type="button"
            onClick={() => setExpanded((e) => !e)}
            className="w-full rounded-lg border-t border-border/60 px-3 py-1.5 text-left text-xs text-muted-foreground hover:bg-foreground/5 hover:text-foreground"
          >
            {expanded ? (
              <T>Show less</T>
            ) : (
              <T>
                Show all <Var>{filtered.length}</Var>
              </T>
            )}
          </button>
        ) : null}
      </div>
    </Section>
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function SourceState<A>({ state, name, off }: { state: Loaded<A>; name: string; off: ReactNode }) {
  return (
    <div className={cn(glass, "mt-3 px-4 py-3 text-sm text-muted-foreground")}>
      {state.status === "off" ? (
        off
      ) : state.status === "loading" ? (
        <T>
          Loading <Var>{name}</Var>…
        </T>
      ) : state.status === "error" ? (
        <T>
          <Var>{name}</Var>: <Var>{state.message}</Var>
        </T>
      ) : null}
    </div>
  );
}

function SyncChip({
  thb,
  now,
}: {
  thb: Loaded<{
    sync: ReadonlyArray<{ label: string; last_success: string | null; error: string | null }>;
  }>;
  now: Date;
}) {
  if (thb.status !== "ready") return null;
  const failing = thb.data.sync.filter((s) => s.error !== null);
  const newest = thb.data.sync
    .map((s) => s.last_success)
    .filter((s): s is string => s !== null)
    .toSorted()
    .at(-1);
  return (
    <span
      className={cn(
        "rounded-full border px-2 py-0.5 text-xs",
        failing.length > 0
          ? "border-warning/50 text-warning-foreground"
          : "border-border text-muted-foreground",
      )}
    >
      {failing.length > 0 ? (
        <T>
          THB: <Var>{failing.map((s) => s.label).join(", ")}</Var> failing
        </T>
      ) : (
        <T>
          THB synced <Var>{ago(newest ?? null, now)}</Var> ago
        </T>
      )}
    </span>
  );
}

function SourcesButton({
  sources,
  onChange,
}: {
  sources: HomeSources;
  onChange: (value: HomeSources) => void;
}) {
  const gt = useGT();
  const field = (key: keyof HomeSources, label: string, type = "text") => (
    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
      {label}
      <Input
        type={type}
        size="sm"
        defaultValue={sources[key]}
        onBlur={(e) => {
          if (e.currentTarget.value !== sources[key])
            onChange({ ...sources, [key]: e.currentTarget.value });
        }}
      />
    </label>
  );
  return (
    <Popover>
      <PopoverTrigger
        render={<Button size="icon-sm" variant="ghost-muted" aria-label={gt`Home sources`} />}
      >
        <SettingsIcon />
      </PopoverTrigger>
      <PopoverPopup side="bottom" align="end" className="w-80">
        <div className="flex flex-col gap-3">
          <div className="text-sm font-medium">
            <T>Sources</T>
          </div>
          {field("frontierUrl", gt`Frontier address`)}
          {field("thbUrl", gt`thb-dashboard address`)}
          {field("thbToken", gt`thb-dashboard API token`, "password")}
          <p className="text-xs text-muted-foreground">
            <T>Stored on this device only. Use a read-only API token.</T>
          </p>
        </div>
      </PopoverPopup>
    </Popover>
  );
}
