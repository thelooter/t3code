import { describe, expect, it } from "vite-plus/test";

import {
  buildTimeline,
  countdown,
  frontierEvents,
  thbEvents,
  weekKinds,
} from "./homeTimeline.logic";

const now = new Date(2026, 11, 17, 18, 14);
const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m);

describe("buildTimeline", () => {
  const events = thbEvents({
    classes: [
      {
        start: at(17, 8, 30).toISOString(),
        end: at(17, 10).toISOString(),
        kind: "V",
        title: "BS/RN",
        room: "C.0.08",
      },
      {
        start: at(17, 18).toISOString(),
        end: at(17, 19, 30).toISOString(),
        kind: "Ü",
        title: "Running",
        room: "C.2.11",
      },
      {
        start: at(18, 8, 30).toISOString(),
        end: at(18, 10).toISOString(),
        kind: "V",
        title: "Sicherheit",
        room: "C.3.03",
      },
      {
        start: at(23, 9).toISOString(),
        end: at(23, 11).toISOString(),
        kind: "V",
        title: "Mathe II Probeklausur",
        room: "",
      },
    ],
    deadlines: [
      {
        id: 1,
        name: "Blatt 9",
        course: "Mathe II",
        due: at(18, 23, 59).toISOString(),
        done: false,
        url: "u",
      },
      {
        id: 2,
        name: "Done already",
        course: "X",
        due: at(18, 12).toISOString(),
        done: true,
        url: "u",
      },
      {
        id: 3,
        name: "Far away",
        course: "X",
        due: at(30, 12).toISOString(),
        done: false,
        url: "u",
      },
    ],
    loans: [{ nr: "21:1", title: "Computernetzwerke", due: at(21, 23, 59).toISOString() }],
  });
  const timeline = buildTimeline(events, now, 7);

  it("folds today's finished events into earlier and keeps running ones upcoming", () => {
    expect(timeline.earlier.map((e) => e.title)).toEqual(["BS/RN"]);
    expect(timeline.days[0]?.offset).toBe(0);
    expect(timeline.days[0]?.events.map((e) => e.title)).toEqual(["Running"]);
  });

  it("groups upcoming days in order, drops done and out-of-horizon items, marks exams", () => {
    expect(timeline.days.map((d) => d.offset)).toEqual([0, 1, 4, 6]);
    expect(timeline.days[1]?.events.map((e) => e.title)).toEqual(["Sicherheit", "Blatt 9"]);
    expect(timeline.days[3]?.events[0]?.kind).toBe("exam");
    expect(timeline.days.flatMap((d) => d.events).some((e) => e.title === "Done already")).toBe(
      false,
    );
  });

  it("lists kinds per day for the week strip", () => {
    const week = weekKinds(events, now, 7);
    expect(week[1]?.kinds).toEqual(["deadline", "lecture"]);
    expect(week[4]?.kinds).toEqual(["library"]);
  });
});

describe("countdown", () => {
  it("switches units and turns hot under 48 hours", () => {
    expect(countdown(at(17, 18, 40), now)).toEqual({ label: "26m", hot: true });
    expect(countdown(at(18, 23, 59), now)).toEqual({ label: "30h", hot: true });
    expect(countdown(at(21, 12), now)).toEqual({ label: "4d", hot: false });
  });
});

describe("frontierEvents", () => {
  it("puts today's queue on today and future reviews on their due day", () => {
    const events = frontierEvents(
      [
        {
          id: "math",
          name: "Mathematics",
          due: 2,
          tasks: { review: 2, lesson: 1 },
          upcoming: ["2026-12-19", "2026-12-19"],
        },
      ],
      "http://127.0.0.1:4870/",
      now,
    );
    expect(events.map((e) => [e.at.getDate(), e.detail, e.badge, e.href])).toEqual([
      [17, "2 reviews · 1 lesson", "3", "http://127.0.0.1:4870/#/c/math/review"],
      [19, "2 reviews", "2", "http://127.0.0.1:4870/#/c/math"],
    ]);
  });
});
