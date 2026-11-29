import { dayString } from "./capture.js";
import { sameID } from "./sync.js";
import { groupTasks } from "./task-groups.js";

const priority = { high: 3, medium: 2, low: 1 };

export function shiftPlannerDay(day, offset) {
  const date = new Date(day.year, day.month - 1, day.day, 12);
  date.setDate(date.getDate() + offset);
  return { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() };
}

export function sphereWeek(day, mondayFirst) {
  const weekday = new Date(day.year, day.month - 1, day.day, 12).getDay();
  const offset = mondayFirst ? (weekday + 6) % 7 : weekday;
  return Array.from({ length: 7 }, (_, index) => shiftPlannerDay(day, index - offset));
}

export function sphereTasks(tasks, day, current) {
  const key = dayString(day);
  const isToday = key === dayString(current);
  const active = isToday
    ? groupTasks(tasks, key, dayString(shiftPlannerDay(day, 1))).todayWorkload
    : tasks.filter(task => !task.isCompleted && !task.isArchived && [task.scheduledDay, task.dueDay].some(date => dayString(date) === key));
  const start = task => dayString(task.scheduledDay) === key ? (task.scheduledStartMinutes ?? 1440) : 1440;
  const urgency = task => dayString(task.dueDay) && dayString(task.dueDay) <= key ? 0 : dayString(task.scheduledDay) === key ? 1 : 2;
  return active.sort((a, b) => (start(a) - start(b)) || urgency(a) - urgency(b) ||
    (priority[b.priority] || 0) - (priority[a.priority] || 0) ||
    (a.sortOrder || 0) - (b.sortOrder || 0) || a.id.localeCompare(b.id));
}

export function sphereIndex(tasks, selectedID, previousIndex) {
  const position = selectedID == null ? -1 : tasks.findIndex(task => sameID(task.id, selectedID));
  return position >= 0 ? position : Math.max(0, Math.min(previousIndex, tasks.length - 1));
}

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function orbitPosition(offset) {
  const angle = clamp(offset, -2.8, 2.8) * 0.56;
  const x = Math.sin(angle) * 43;
  const depth = Math.cos(angle);
  return { x, y: depth * 18 - x * 0.33, opacity: clamp((2.8 - Math.abs(offset)) * 1.2, 0, 1), depth };
}

export function orbitRelease(start, offset, velocity, stepWidth, lastIndex) {
  if (Math.abs(offset) < 26) return start;
  const dragged = offset / stepWidth;
  const lead = Math.abs(dragged) > 0.8 ? clamp(velocity * 0.12, -1, 1) : 0;
  const signed = Math.sign(dragged);
  return clamp(start + signed * clamp(Math.round((dragged + lead) * signed), 1, 3), 0, lastIndex);
}

export function connectSphereDrag(stage, { index, count, reducedMotion, onFrame, onSelect, onEnd }) {
  const lastIndex = Math.max(0, count - 1);
  let position = index;
  let goal = index;
  let speed = 0;
  let pitch = 0;
  let pressure = 0;
  let frame = 0;
  let previousTime;
  let drag;
  let draggedPointer = null;

  function show() { onFrame(position, pitch, pressure); }
  function tick(time) {
    frame = 0;
    if (!stage.isConnected) return;
    const step = previousTime == null ? 1 / 60 : clamp((time - previousTime) / 1000, 0.001, 0.024);
    previousTime = time;
    speed += ((goal - position) * 320 - speed * 33) * step;
    position += speed * step;
    pitch *= Math.exp(-step * 16);
    pressure *= Math.exp(-step * 22);
    if (Math.abs(position - goal) + Math.abs(speed) + Math.abs(pitch) + pressure < 0.005) {
      position = goal; speed = pitch = pressure = 0; previousTime = undefined;
      show();
      return;
    }
    show();
    frame = requestAnimationFrame(tick);
  }
  function go(next, momentum = 0) {
    goal = clamp(next, 0, lastIndex);
    if (reducedMotion.matches) {
      cancelAnimationFrame(frame); frame = 0; previousTime = undefined;
      position = goal; speed = pitch = pressure = 0;
      show();
    } else {
      speed = clamp(momentum, -10, 10);
      if (!frame) { previousTime = undefined; frame = requestAnimationFrame(tick); }
    }
  }
  function onPreference() { if (reducedMotion.matches) go(goal); }
  reducedMotion.addEventListener("change", onPreference);
  show();

  stage.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0 || event.target.closest(".sphere-controls")) return;
    draggedPointer = null;
    cancelAnimationFrame(frame); frame = 0; previousTime = undefined;
    drag = {
      id: event.pointerId, x: event.clientX, y: event.clientY, time: event.timeStamp,
      start: goal, at: position, last: 0, velocity: 0, horizontal: false,
      width: Math.max(78, stage.clientWidth * 0.24),
    };
  });
  stage.addEventListener("pointermove", event => {
    if (drag?.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.horizontal) {
      if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx)) { drag = null; go(goal); return; }
      if (Math.abs(dx) < 5 || Math.abs(dx) <= Math.abs(dy)) return;
      drag.horizontal = true;
      stage.setPointerCapture(event.pointerId);
      stage.dataset.dragging = "true";
    }
    const offset = -dx;
    const velocity = (offset - drag.last) / (Math.max(8, event.timeStamp - drag.time) / 1000 * drag.width);
    drag.velocity += (clamp(velocity, -12, 12) - drag.velocity) * 0.65;
    drag.last = offset;
    drag.time = event.timeStamp;
    if (reducedMotion.matches) return;
    const wanted = drag.at + clamp(offset / drag.width, -3, 3);
    const limited = clamp(wanted, 0, lastIndex);
    position = limited + Math.tanh((wanted - limited) * 1.8) * 0.27;
    pitch = clamp(-dy / stage.clientHeight * 1.7, -0.55, 0.55);
    pressure = 1;
    show();
  });
  function finish(event, cancelled) {
    if (drag?.id !== event.pointerId) return;
    const { horizontal, last, start, time, velocity, width } = drag;
    drag = null;
    if (!horizontal) { go(goal); return; }
    delete stage.dataset.dragging;
    draggedPointer = event.pointerId;
    const momentum = cancelled || event.timeStamp - time > 85 ? 0 : velocity;
    const next = cancelled ? goal : orbitRelease(start, last, momentum, width, lastIndex);
    onSelect(next, next === start ? 0 : momentum);
    onEnd();
  }
  stage.addEventListener("pointerup", event => finish(event, false));
  stage.addEventListener("pointercancel", event => finish(event, true));
  stage.addEventListener("lostpointercapture", event => finish(event, true));
  stage.addEventListener("pointerleave", event => {
    if (!drag?.horizontal) finish(event, true);
  });
  stage.addEventListener("click", event => {
    if (draggedPointer === null || event.pointerId !== draggedPointer || event.detail === 0) return;
    event.stopPropagation();
    draggedPointer = null;
  }, true);
  return { go, dispose() { cancelAnimationFrame(frame); reducedMotion.removeEventListener("change", onPreference); } };
}
