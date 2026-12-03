import test from "node:test";
import assert from "node:assert/strict";
import type { Task } from "./types.ts";
import { reconcile, VENTURE_IDEA_ID as P, type Rows } from "./venture-sync.ts";

const task = (id: string, extra: Partial<Task> = {}) =>
  ({ id, title: id, workstream: "brand", status: "NOT STARTED", ...extra }) as Task;
const key = (id: string) => `${P}/t/pcc-${id}`;

test("first run imports lists and tasks with their done state", () => {
  const plan = reconcile([task("a", { status: "COMPLETE" }), task("b", { afterLaunch: true }), task("c", { partOf: "a" })], {}, {});
  assert.equal((plan.push[key("a")] as { done: boolean }).done, true);
  assert.equal((plan.push[key("b")] as { list: string }).list, "pcc-after");
  assert.ok(plan.push[`${P}/l/pcc-brand`] && plan.push[`${P}/l/pcc-after`]);
  assert.equal(plan.push[key("c")], undefined);
});

test("a tick in the Venture Lab completes the task here", () => {
  const first = reconcile([task("a")], {}, {});
  const rows: Rows = { ...first.push, [key("a")]: { ...first.push[key("a")], done: true } as Rows[string] };
  const plan = reconcile([task("a")], rows, first.base);
  assert.deepEqual(plan.apply, { a: true });
  assert.equal(plan.push[key("a")], undefined);
  assert.equal(plan.base.a.done, true);
});

test("completing here ticks it there", () => {
  const first = reconcile([task("a")], {}, {});
  const plan = reconcile([task("a", { status: "COMPLETE" })], first.push, first.base);
  assert.equal((plan.push[key("a")] as { done: boolean }).done, true);
  assert.deepEqual(plan.apply, {});
});

test("deleted in the Venture Lab stays deleted; deleted here goes gone there", () => {
  const first = reconcile([task("a"), task("b")], {}, {});
  const rows: Rows = { ...first.push, [key("a")]: { ...first.push[key("a")], gone: true } as Rows[string] };
  const plan = reconcile([task("a")], rows, first.base);
  assert.equal(plan.push[key("a")], undefined);
  assert.equal(plan.push[key("b")]?.gone, true);
});
