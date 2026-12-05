import type { API } from "@stoat/lib";

export interface OrderedCategory {
  id: string;
  title: string;
  channelIds: string[];
}

/**
 * Konkord: the previous object of each entry whose contents didn't change
 * (`same`), the new one otherwise. A list rebuilt with new objects redrew
 * every row of the channel list, and kept the old rows in memory: on every
 * change to any channel of the group (opening one, a new message), 22/11
 * (perf/soak.cjs: +3600 elements per round of 15 channels)
 */
export function reuseUnchanged<T extends { id: string }>(
  previous: ReadonlyMap<string, T>,
  next: T[],
  same: (before: T, now: T) => boolean,
): { list: T[]; byId: Map<string, T> } {
  const byId = new Map<string, T>();
  const list = next.map((entry) => {
    const before = previous.get(entry.id);
    const kept = before && same(before, entry) ? before : entry;
    byId.set(entry.id, kept);
    return kept;
  });
  return { list, byId };
}

/** Konkord: the same items in the same order (compared one by one) */
export const sameItems = (a: readonly unknown[], b: readonly unknown[]) =>
  a.length === b.length && a.every((item, i) => item === b[i]);

export function orderedCategories(
  categories: API.Category[] | undefined,
  knownChannelIds: string[],
): OrderedCategory[] {
  const known = new Set(knownChannelIds);
  const uncategorised = new Set(knownChannelIds);

  const ordered = (categories ?? [])
    .map((category) => {
      for (const id of category.channels) {
        uncategorised.delete(id);
      }

      return {
        id: category.id,
        title: category.title,
        channelIds: category.channels,
      };
    })
    .filter(
      (category) =>
        category.id !== "default" ||
        category.channelIds.some((id) => known.has(id)),
    );

  const uncategorisedIds = [...uncategorised];
  const defaultCategory = ordered.find((category) => category.id === "default");

  if (defaultCategory) {
    defaultCategory.channelIds = [
      ...defaultCategory.channelIds,
      ...uncategorisedIds,
    ];
  } else {
    ordered.unshift({
      id: "default",
      title: "Default",
      channelIds: uncategorisedIds,
    });
  }

  return ordered;
}

export function applyChannelOrdering(
  channelIds: string[],
  visibleIds: string[],
  reorderedIds: string[],
) {
  const newOrdering: string[] = [];
  const visible = new Set(visibleIds);
  const remaining = [...channelIds];

  for (const orderedId of reorderedIds) {
    const index = remaining.indexOf(orderedId);

    if (index === -1) {
      newOrdering.push(orderedId);
      continue;
    }

    const leading = remaining.splice(0, index);

    newOrdering.push(...leading.filter((id) => !visible.has(id)));

    // invariant: remaining[0] === orderedId
    newOrdering.push(remaining.shift()!);

    remaining.unshift(...leading.filter((id) => visible.has(id)));
  }

  return [...newOrdering, ...remaining.filter((id) => !visible.has(id))];
}
