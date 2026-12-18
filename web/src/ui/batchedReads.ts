// Many small asks made into one: what is drawn for each of a list's entries asks for its own entry, and the entries asked
// for in the same moment go out as one read.

/** A read of one number's answer, over `read`, which answers for many at once. A failed read answers null for its numbers. */
export function batchedReads<Answer>(
  read: (ids: readonly number[]) => Promise<(id: number) => Answer | null>,
): (id: number) => Promise<Answer | null> {
  let waiting: Set<number> | null = null;
  let answer: Promise<((id: number) => Answer | null) | null> | null = null;
  return async (id) => {
    if (waiting === null) {
      const ids = new Set<number>();
      waiting = ids;
      answer = Promise.resolve().then(() => {
        waiting = null;
        return read([...ids]);
      }).catch(() => null);
    }
    waiting.add(id);
    const found = await answer;
    return found ? found(id) : null;
  };
}
