const AT_ONCE = 4;

interface Paid {
  costMicros: number;
}

/**
 * Runs paid work a few pieces at a time. A piece only starts when the limit still covers it and
 * everything already running, so the limit can't be passed.
 */
export async function withinLimit<Item, Result extends Paid>(
  items: readonly Item[],
  { limitUsd, reserveUsd, work }: { limitUsd: number; /** More than one piece has ever cost. */ reserveUsd: number; work: (item: Item) => Promise<Result> },
): Promise<{ status: "complete" | "stopped"; done: Result[] }> {
  const waiting = [...items.entries()];
  const done = new Map<number, Result>();
  const running = new Map<number, Promise<void>>();
  let spentUsd = 0;
  while (waiting.length || running.size) {
    const affordable = spentUsd + (running.size + 1) * reserveUsd <= limitUsd;
    if (waiting.length && affordable && running.size < AT_ONCE) {
      const [index, item] = waiting.shift()!;
      running.set(
        index,
        work(item).then((result) => {
          spentUsd += result.costMicros / 1e6;
          done.set(index, result);
          running.delete(index);
        }),
      );
    } else if (running.size) await Promise.race(running.values());
    else break;
  }
  return { status: waiting.length ? "stopped" : "complete", done: items.flatMap((_, index) => done.get(index) ?? []) };
}
