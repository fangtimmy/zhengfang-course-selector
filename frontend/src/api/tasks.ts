import { proxy, subscribe } from "valtio";
import { isActive, type Job } from "../../../shared/jobs";

export const tasks = proxy({ items: [] as Job[], connected: false });

// The finishing event can arrive before the 202 response. Check the snapshot first.
export function waitForCompletion(id: string) {
  return new Promise<void>((resolve) => {
    const check = () => {
      const job = tasks.items.find((j) => j.id === id);
      if (job && !isActive(job)) finish();
    };
    const finish = () => {
      unsubscribe();
      clearTimeout(timer);
      resolve();
    };
    const unsubscribe = subscribe(tasks, check);
    // If the stream was interrupted, recheck this task on the local server.
    const timer = setTimeout(finish, tasks.connected ? 10000 : 1500);
    check();
  });
}
