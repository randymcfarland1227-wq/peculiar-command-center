/**
 * Two-way link between these task lists and the "Peculiar Candle" business in the Income & Venture Lab.
 *
 * The Venture Lab keeps each idea's task lists as rows in Life Hub's Worker (`/api/venture-lists`):
 * one row per list (`<idea>/l/<id>`) and per task (`<idea>/t/<id>`), newest `at` wins per row.
 * All three sites share the github.io origin, so this reads Life Hub's key from localStorage
 * (`lifehub-sync`). Each workstream becomes one Venture Lab list (parked tasks go to "After launch"),
 * each task one row. Ticking a row there completes the task here, and completing a task here ticks it there.
 *
 * `reconcile` is pure: it compares this browser's tasks and the remote rows against the last state both
 * sides agreed on (`Base`, kept in localStorage) to tell which side changed.
 */
import { WORKSTREAM_LABEL, WORKSTREAMS, type Task, type TaskStatus } from "./types.ts";

export const VENTURE_IDEA_ID = "25f85060-74a4-4dcc-9d75-b574bcdb0f1c";
export const VENTURE_URL = "https://frontier-work-room.randymcfarland1227.workers.dev/api/venture-lists";
export const BASE_KEY = "pcc-venture-sync-v1";
const AFTER = "pcc-after";

export type ListRow = { t: "list"; p: string; id: string; name: string; order: number; x?: Record<string, unknown>; at: string; gone?: boolean };
export type TaskRow = {
  t: "task"; p: string; id: string; list: string; order: number; text: string; done: boolean;
  doneAt?: string; note?: string; due?: string; x?: Record<string, unknown>; at: string; gone?: boolean;
};
export type Row = ListRow | TaskRow;
export type Rows = Record<string, Row>;
/** Last agreed state per task id. */
export type Base = Record<string, { done: boolean; text: string; list: string }>;

const P = VENTURE_IDEA_ID;
export const rowId = (taskId: string) => `pcc-${taskId}`;
const listKey = (id: string) => `${P}/l/${id}`;
const taskKey = (taskId: string) => `${P}/t/${rowId(taskId)}`;

/** Tasks that get a row: everything except folded-in detail tasks (`partOf`). */
export function synced(tasks: Task[]) {
  return tasks.filter((task) => !task.partOf);
}

export function listFor(task: Task) {
  return task.afterLaunch ? AFTER : `pcc-${task.workstream}`;
}

/** Status to fall back to when a task is unticked in the Venture Lab. */
export function reopenStatus(task: Task): TaskStatus {
  return task.steps?.some((step) => step.value.trim()) ? "IN PROGRESS" : "NOT STARTED";
}

export type Plan = {
  /** Rows to send to the Worker. */
  push: Rows;
  /** Task id → done, changed in the Venture Lab, to apply here. */
  apply: Record<string, boolean>;
  base: Base;
};

export function reconcile(tasks: Task[], rows: Rows, base: Base, now = new Date().toISOString()): Plan {
  const push: Rows = {};
  const apply: Record<string, boolean> = {};
  const next: Base = {};

  const listNames: [string, string][] = [
    ...WORKSTREAMS.map((ws) => [`pcc-${ws}`, WORKSTREAM_LABEL[ws]] as [string, string]),
    [AFTER, "After launch"],
  ];
  const mine = synced(tasks);
  listNames.forEach(([id, name], order) => {
    if (!mine.some((task) => listFor(task) === id)) return;
    if (!rows[listKey(id)]) push[listKey(id)] = { t: "list", p: P, id, name, order: 100 + order, at: now };
  });

  const orderIn = new Map<string, number>();
  for (const task of mine) {
    const list = listFor(task);
    const order = orderIn.get(list) ?? 0;
    orderIn.set(list, order + 1);
    const key = taskKey(task.id);
    const remote = rows[key] as TaskRow | undefined;
    const done = task.status === "COMPLETE";
    const was = base[task.id];
    const row = (doneNow: boolean): TaskRow => ({
      ...(remote ?? {}),
      t: "task", p: P, id: rowId(task.id), list, order: remote && was ? remote.order : order,
      text: task.title, done: doneNow,
      ...(doneNow ? { doneAt: remote?.done ? remote.doneAt ?? now : now } : { doneAt: undefined }),
      x: { ...(remote?.x ?? {}), pcc: task.id },
      at: now,
    });

    if (!remote) {
      // First time (import), or a new task here. If the Venture Lab deleted it, `was` is set and the
      // row is `gone`, not missing, so it never comes back by itself.
      push[key] = row(done);
      next[task.id] = { done, text: task.title, list };
      continue;
    }
    if (remote.gone) {
      next[task.id] = { done, text: task.title, list };
      continue;
    }
    const remoteChanged = was ? remote.done !== was.done : remote.done !== done;
    const localChanged = was ? done !== was.done : false;
    let agreed = done;
    if (localChanged || (was && (task.title !== was.text || list !== was.list))) {
      // This side changed (or both did, and this edit is the newer one): send it.
      push[key] = row(done);
    } else if (remoteChanged) {
      apply[task.id] = remote.done;
      agreed = remote.done;
    }
    next[task.id] = { done: agreed, text: task.title, list };
  }

  // Tasks deleted here leave the Venture Lab too.
  for (const id of Object.keys(base)) {
    if (next[id]) continue;
    const key = taskKey(id);
    const remote = rows[key];
    if (remote && !remote.gone) push[key] = { ...remote, gone: true, at: now };
  }
  return { push, apply, base: next };
}
