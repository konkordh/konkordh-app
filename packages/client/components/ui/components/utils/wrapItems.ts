/**
 * The dnd zone library requires you to have an id key
 */
export interface ContainerItem<T> {
  id: string;
  item: T;
}

/**
 * Konkord: each item in its wrapper, the previous wrapper when the item is
 * the same object: new wrappers every time made the list draw every row
 * again on any change (and the old rows stayed in memory), 22/11
 * @param known the wrappers so far by id, updated here
 */
export function wrapItems<T>(
  items: ({ id: string } & T)[],
  known: Map<string, ContainerItem<T>>,
): ContainerItem<T>[] {
  const seen = new Set<string>();
  const wrapped = items.map((item) => {
    seen.add(item.id);
    const before = known.get(item.id);
    if (before && before.item === item) return before;
    const fresh = { id: item.id, item };
    known.set(item.id, fresh);
    return fresh;
  });
  for (const id of [...known.keys()]) if (!seen.has(id)) known.delete(id);
  return wrapped;
}

