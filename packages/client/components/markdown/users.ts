import { type Accessor, createContext, createMemo, useContext } from "solid-js";

import { ServerMember, User } from "stoat.js";

import { useClient } from "@revolt/client";
import { useSmartParams } from "@revolt/routing";
import { firstWorking } from "@revolt/ui/components/utils/brokenPictures";

// TODO: move to @revolt/common?

/**
 * Resolved user information
 */
interface UserInformation {
  /**
   * Username or nickname
   */
  username: string;

  /**
   * Avatar or server profile avatar
   */
  avatar?: string;

  /**
   * Konkord: the same photo standing still
   */
  stillAvatar?: string;

  /**
   * Role colour
   */
  colour?: string | null;

  /**
   * Underlying user
   */
  user?: User;

  /**
   * Underlying member
   */
  member?: ServerMember;
}

/**
 * Create user information from given objects
 * @param user User
 * @param member Member
 * @returns Information
 */
export function userInformation(user?: User, member?: ServerMember) {
  return {
    username: member?.nickname ?? user?.displayName ?? "Unknown User",
    // Konkord: a group's photo the file server can't give: the profile's
    avatar: firstWorking(member?.animatedAvatarURL, user?.animatedAvatarURL),
    // Konkord: the same photo standing still (an animated one plays only
    // where it is the focus: the call, a hovered member)
    stillAvatar: firstWorking(member?.avatarURL, user?.avatarURL),
    colour: member?.roleColour,
    user,
    member,
  };
}

/**
 * Konkord: the group whose photos and names to show, when it isn't the page
 * open (the call: its group, wherever the person is looking; undefined, a
 * call outside groups: the profiles'). A user showed one photo on
 * the friends' page and another in the group's call, the group's own.
 */
export const PeopleGroupContext = createContext<Accessor<string | undefined>>();

/**
 * Resolve multiple users by their ID within the current context
 * @param ids User IDs
 * @param filterNull Filter out null values
 * @returns User information
 */
export function useUsers(
  ids: string[] | Accessor<string[]>,
  filterNull?: boolean,
  onlyCached?: boolean,
): Accessor<(UserInformation | undefined)[]> {
  // TODO: use a context here for when we do multi view :)
  const params = useSmartParams();
  const clientAccessor = useClient();
  const peopleGroup = useContext(PeopleGroupContext);
  const serverId = () => (peopleGroup ? peopleGroup() : params().serverId);

  const pending = new Map<string, Promise<unknown>>();
  /** Konkord: a group's member not loaded yet (a call seen from elsewhere) */
  function ensureMember(server: string, id: string) {
    const key = `${server}:${id}`;
    if (pending.has(key)) return;
    const promise = clientAccessor()
      .servers.get(server)
      ?.fetchMember(id)
      .catch(() => undefined);
    if (!promise) return;
    pending.set(key, promise);
    // (a failed one is asked again on the next change)
    void promise.then((member) => {
      if (!member) pending.delete(key);
    });
  }
  function ensureUser(id: string) {
    if (clientAccessor().users.has(id) || pending.has(id)) return;
    const promise = clientAccessor()
      .users.fetch(id)
      .catch(() => undefined);

    pending.set(id, promise);

    promise.finally(() => {
      pending.delete(id);
    });
  }

  const users = createMemo(() => {
    const list = (typeof ids === "function" ? ids() : ids).map((id) => {
      const user = clientAccessor().users.get(id);
      if (!user) {
        // Fetch the user in the background and return an unknown user for now
        if (!onlyCached) ensureUser(id);
        return userInformation();
      }

      const server = serverId();
      const member = server
        ? clientAccessor().serverMembers.getByKey({ server, user: user.id })
        : undefined;
      if (server && !member && peopleGroup && !onlyCached)
        ensureMember(server, user.id);
      return userInformation(user, member);
    });

    return filterNull ? list.filter((x) => x) : list;
  });

  return users;
}

/**
 * Use a specific user by their ID
 * @param id ID
 * @returns User information
 */
export function useUser(
  id: string | Accessor<string>,
): Accessor<UserInformation> {
  const users = useUsers(typeof id === "function" ? () => [id()] : [id]);
  return () => users()[0] ?? { username: "Unknown User" };
}
