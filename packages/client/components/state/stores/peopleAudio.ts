/**
 * Konkord: what the viewer chose for each person in calls follows
 * the account (settings store, like the accepted cameras), so it holds on
 * every device. Only what differs from normal is kept:
 * v voice volume (0 to 3; normal 1)
 * m voice muted
 * e sound effects muted
 *   sv stream sound volume (0 to 3; normal 1)
 *   sm stream sound muted
 * h camera and stream left out
 */
export type PersonAudio = {
  v?: number;
  m?: true;
  e?: true;
  sv?: number;
  sm?: true;
  h?: true;
};
export type PeopleAudio = Record<string, PersonAudio>;
/** a change: a value, or null for "back to normal" */
export type PersonAudioChange = {
  [K in keyof PersonAudio]?: PersonAudio[K] | null | false;
};

/** a Stoat user id (ULID) */
const USER_ID = /^[0-9A-HJKMNP-TV-Z]{26}$/;

/** at most this many people kept (the account's settings have a size limit) */
export const MAX_PEOPLE_AUDIO = 400;

/** a volume as kept: 0 to 3, two decimals; undefined when normal or wrong */
function volume(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return;
  const kept = Math.round(Math.max(0, Math.min(3, value)) * 100) / 100;
  return kept === 1 ? undefined : kept;
}

/** one person's choices, checked; undefined when all normal */
export function personAudio(value: unknown): PersonAudio | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const given = value as Record<string, unknown>;
  const person: PersonAudio = {};
  const v = volume(given.v);
  if (v !== undefined) person.v = v;
  if (given.m === true) person.m = true;
  if (given.e === true) person.e = true;
  const sv = volume(given.sv);
  if (sv !== undefined) person.sv = sv;
  if (given.sm === true) person.sm = true;
  if (given.h === true) person.h = true;
  return Object.keys(person).length ? person : undefined;
}

/**
 * The list as saved, checked: only user ids, only real choices, at most
 * MAX_PEOPLE_AUDIO (the last ones changed stay); undefined when empty
 */
export function peopleAudio(value: unknown): PeopleAudio | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const kept = Object.entries(value as Record<string, unknown>)
    .filter(([id]) => USER_ID.test(id))
    .map(([id, person]) => [id, personAudio(person)] as const)
    .filter((entry): entry is [string, PersonAudio] => !!entry[1])
    .slice(-MAX_PEOPLE_AUDIO);
  return kept.length ? Object.fromEntries(kept) : undefined;
}

/** The list with one person's choices changed (moved to the end: kept longest) */
export function withPersonAudio(
  list: PeopleAudio | undefined,
  userId: string,
  change: PersonAudioChange,
): PeopleAudio {
  const next: Record<string, PersonAudio> = { ...(list ?? {}) };
  const person: Record<string, unknown> = { ...(next[userId] ?? {}) };
  for (const [key, value] of Object.entries(change)) {
    if (value === null || value === false || value === undefined)
      delete person[key];
    else person[key] = value;
  }
  delete next[userId];
  const checked = USER_ID.test(userId) ? personAudio(person) : undefined;
  if (checked) next[userId] = checked;
  return peopleAudio(next) ?? {};
}

/** the choices this device kept before they followed the account */
export type LegacyPeopleAudio = {
  userVolumes?: Record<string, number>;
  userMutes?: Record<string, boolean>;
  userEffectsMuted?: Record<string, boolean>;
  screenShareVolumes?: Record<string, number>;
  screenShareMutes?: Record<string, boolean>;
  userVideoHidden?: Record<string, boolean>;
};

/** One person's choices as this device kept them before */
export function legacyPerson(
  legacy: LegacyPeopleAudio,
  userId: string,
): PersonAudio | undefined {
  return personAudio({
    v: legacy.userVolumes?.[userId],
    m: legacy.userMutes?.[userId] === true || undefined,
    e: legacy.userEffectsMuted?.[userId] === true || undefined,
    sv: legacy.screenShareVolumes?.[userId],
    sm: legacy.screenShareMutes?.[userId] === true || undefined,
    h: legacy.userVideoHidden?.[userId] === true || undefined,
  });
}

/** everyone this device kept a choice for before */
export function legacyPeople(legacy: LegacyPeopleAudio): string[] {
  return [
    ...new Set(
      [
        legacy.userVolumes,
        legacy.userMutes,
        legacy.userEffectsMuted,
        legacy.screenShareVolumes,
        legacy.screenShareMutes,
        legacy.userVideoHidden,
      ].flatMap((list) => Object.keys(list ?? {})),
    ),
  ];
}

/**
 * The account's list with this device's older choices added, for people
 * the account has nothing for (what the account has wins)
 */
export function withLegacy(
  list: PeopleAudio | undefined,
  legacy: LegacyPeopleAudio,
): PeopleAudio {
  const next: Record<string, PersonAudio> = { ...(list ?? {}) };
  for (const id of legacyPeople(legacy)) {
    if (next[id]) continue;
    const person = legacyPerson(legacy, id);
    if (person) next[id] = person;
  }
  return peopleAudio(next) ?? {};
}
