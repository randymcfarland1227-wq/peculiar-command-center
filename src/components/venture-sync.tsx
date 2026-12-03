import { useEffect } from "react";
import { usePeculiar } from "@/lib/peculiar/store";
import { BASE_KEY, reconcile, reopenStatus, VENTURE_URL, type Base, type Rows } from "@/lib/peculiar/venture-sync";

function lifeHubKey(): string | null {
  try {
    const raw = localStorage.getItem("lifehub-sync");
    const key = raw ? (JSON.parse(raw) as { key?: string }).key : undefined;
    return key && key.length >= 24 ? key : null;
  } catch {
    return null;
  }
}

async function call(key: string, rows?: Rows): Promise<Rows> {
  const res = await fetch(VENTURE_URL, {
    method: rows ? "POST" : "GET",
    headers: { "X-Sync-Key": key, ...(rows ? { "Content-Type": "application/json" } : {}) },
    ...(rows ? { body: JSON.stringify({ rows }) } : {}),
    cache: "no-store",
  });
  const data = (await res.json()) as { ok?: boolean; rows?: Rows; error?: string };
  if (!res.ok || !data.ok || !data.rows) throw new Error(data.error || `HTTP ${res.status}`);
  return data.rows;
}

function readBase(): Base {
  try {
    return JSON.parse(localStorage.getItem(BASE_KEY) || "{}") as Base;
  } catch {
    return {};
  }
}

/**
 * Keeps the task lists in step with the Peculiar Candle business in the Venture Lab (see venture-sync.ts).
 * Runs only in the standalone site with Life Hub's key present; Life Hub's embedded copy leaves it alone.
 */
export function VentureSync() {
  useEffect(() => {
    if (window.parent !== window) return;
    const key = lifeHubKey();
    if (!key) return;
    let busy = false;
    let again = false;
    let alive = true;

    const run = async () => {
      if (busy) {
        again = true;
        return;
      }
      busy = true;
      try {
        if (!usePeculiar.persist.hasHydrated()) return;
        const rows = await call(key);
        if (!alive) return;
        const { tasks, updateTask } = usePeculiar.getState();
        const plan = reconcile(tasks, rows, readBase());
        for (const [id, done] of Object.entries(plan.apply)) {
          const task = tasks.find((item) => item.id === id);
          if (task) updateTask(id, { status: done ? "COMPLETE" : reopenStatus(task) });
        }
        if (Object.keys(plan.push).length) await call(key, plan.push);
        localStorage.setItem(BASE_KEY, JSON.stringify(plan.base));
      } catch (error) {
        console.debug("[pcc] venture sync", error);
      } finally {
        busy = false;
        if (again && alive) {
          again = false;
          void run();
        }
      }
    };

    let timer = 0;
    const soon = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void run(), 1500);
    };
    const offHydrate = usePeculiar.persist.onFinishHydration(() => soon());
    // Task edits here go out shortly after they happen.
    const offTasks = usePeculiar.subscribe((s, prev) => {
      if (s.tasks !== prev.tasks) soon();
    });
    const every = window.setInterval(() => {
      if (document.visibilityState === "visible") void run();
    }, 30_000);
    const onShow = () => {
      if (document.visibilityState === "visible") void run();
    };
    document.addEventListener("visibilitychange", onShow);
    if (usePeculiar.persist.hasHydrated()) soon();
    return () => {
      alive = false;
      window.clearTimeout(timer);
      window.clearInterval(every);
      offHydrate();
      offTasks();
      document.removeEventListener("visibilitychange", onShow);
    };
  }, []);
  return null;
}
