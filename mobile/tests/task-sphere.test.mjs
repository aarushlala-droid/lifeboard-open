import test from "node:test";
import assert from "node:assert/strict";
import { fromDayString, dayString } from "../web/capture.js";
import { orbitPosition, orbitRelease, sphereIndex, sphereTasks, sphereWeek } from "../web/task-sphere.js";

const current = fromDayString("2026-11-29");
const previous = fromDayString("2026-11-28");
const next = fromDayString("2026-11-30");

test("the sphere orders all open tasks by deadline and then priority", () => {
  const tasks = [
    { id: "Carry over", scheduledDay: previous, scheduledStartMinutes: 60 },
    { id: "Late block", scheduledDay: current, scheduledStartMinutes: 990 },
    { id: "Due twice", scheduledDay: current, dueDay: current, priority: "high" },
    { id: "Early block", scheduledDay: current, scheduledStartMinutes: 540 },
    { id: "Due today, planned tomorrow", scheduledDay: next, scheduledStartMinutes: 480, dueDay: current },
    { id: "Due tomorrow", dueDay: next, priority: "high" },
    { id: "Planned later", scheduledDay: fromDayString("2026-12-02") },
    { id: "Anytime" },
    { id: "High priority anytime", priority: "high" },
    { id: "Completed", scheduledDay: current, isCompleted: true },
    { id: "Archived", scheduledDay: current, isArchived: true },
  ];
  assert.deepEqual(sphereTasks(tasks).map(task => task.id), [
    "Due twice", "Due today, planned tomorrow", "Due tomorrow", "High priority anytime",
    "Carry over", "Early block", "Late block", "Planned later", "Anytime",
  ]);
});

test("weekday headings respect the planner setting across months and daylight saving", () => {
  assert.deepEqual(sphereWeek(current, false).map(dayString),
    ["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"]);
  assert.equal(dayString(sphereWeek(current, true)[0]), "2026-11-23");
  assert.equal(dayString(sphereWeek(fromDayString("2026-03-29"), true)[6]), "2026-03-29");
});

test("selection sticks to its record on refresh and advances to the nearest remaining task", () => {
  const rows = [{ id: "first" }, { id: "SECOND" }, { id: "third" }];
  assert.equal(sphereIndex([rows[1], rows[2], rows[0]], "second", 1), 0);
  assert.equal(sphereIndex([rows[0], rows[2]], "second", 1), 1);
  assert.equal(sphereIndex([rows[0]], "second", 1), 0);
  assert.equal(sphereIndex([], "second", 1), 0);
  assert.equal(orbitPosition(0).x, 0);
  assert.equal(orbitPosition(3).opacity, 0);
  assert.equal(orbitPosition(-1).x, -orbitPosition(1).x);
});

test("short movements are cancelled, flings are bounded, and the orbit stops at either end", () => {
  assert.equal(orbitRelease(2, 22, 9, 84, 8), 2);
  assert.equal(orbitRelease(2, 56, 9, 84, 8), 3);
  assert.equal(orbitRelease(2, 115, 9, 84, 8), 4);
  assert.equal(orbitRelease(2, 320, 12, 84, 8), 5);
  assert.equal(orbitRelease(1, -320, -12, 84, 8), 0);
  assert.equal(orbitRelease(8, 140, 9, 84, 8), 8);
});
