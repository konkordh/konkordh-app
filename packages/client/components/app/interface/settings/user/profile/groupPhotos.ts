/**
 * Konkord: groups where the person set a photo of their own (Server
 * Identities). There it shows instead of the profile's, in the call and the
 * member list: 18/11 a user changed his photo and kept seeing the old one
 * in a group's call, with no hint why.
 */

type GroupLike = {
  name: string;
  member?: { avatar?: unknown } | undefined;
};

/** Groups (by name order) where this account has a photo of its own */
export function groupsWithOwnPhoto<T extends GroupLike>(groups: T[]) {
  return groups
    .filter((group) => !!group.member?.avatar)
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}

/**
 * Groups with a photo of their own first, then the ones showing the
 * profile's, each by name order
 */
export function splitByOwnPhoto<T extends GroupLike>(groups: T[]) {
  const own = groupsWithOwnPhoto(groups);
  return {
    own,
    others: groups
      .filter((group) => !!group.member && !group.member.avatar)
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
  };
}

/** "Amigos", "Amigos e Jogos", "Amigos, Jogos e Música" */
export function namesText(names: string[]) {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} e ${names[names.length - 1]}`;
}
