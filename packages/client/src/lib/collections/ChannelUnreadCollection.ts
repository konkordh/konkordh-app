import { batch, createSignal } from "solid-js";

import { ReactiveSet } from "@solid-primitives/set";

import type { ChannelUnread as APIChannelUnread } from "stoat-api";

import { ChannelUnread } from "../classes/ChannelUnread.js";
import { Channel } from "../classes/index.js";
import type { HydratedChannelUnread } from "../hydration/channelUnread.js";

import { ClassCollection } from "./Collection.js";

/** Konkord: opening waits this long at most for what is unread */
const OPENING_WAIT_MS = 6_000;
/** Konkord: asked again this long after failing, so many times */
const FAILED_WAIT_MS = 10_000;
const TRIES = 6;

const sleep = (ms: number) =>
  new Promise<void>((done) => {
    setTimeout(done, ms);
  });

/**
 * Collection of Channel Unreads
 */
export class ChannelUnreadCollection extends ClassCollection<
  ChannelUnread,
  HydratedChannelUnread
> {
  #known = createSignal(false);
  #opening = 0;

  /**
   * Konkord: whether Stoat has told what is read (before, everything would
   * look unread)
   */
  get known(): boolean {
    return this.#known[0]();
  }

  /**
   * Konkord: what is unread, for the app opening. It opens without it when
   * Stoat takes long, and it comes later: the request got no answer and the
   * app stayed on "Connecting…"; a failed one left it there
   * for good. Coming later, it is announced ("unreadsLate")
   * @returns false when the app connected again meanwhile (that one opens)
   */
  async syncForOpening(): Promise<boolean> {
    const opening = ++this.#opening;
    let opened = false;
    const load = async () => {
      for (let i = 0; i < TRIES; i++) {
        if (i) await sleep(FAILED_WAIT_MS);
        // (connected again meanwhile: that one asks)
        if (opening !== this.#opening || this.client.disposed) return;
        try {
          await this.sync();
        } catch {
          continue;
        }
        if (opened) this.client.emit("unreadsLate");
        return;
      }
    };
    await Promise.race([load(), sleep(OPENING_WAIT_MS)]);
    opened = true;
    return opening === this.#opening;
  }

  /**
   * Load unread information from server
   */
  async sync(): Promise<void> {
    const unreads = await this.client.api.get("/sync/unreads");
    batch(() => {
      for (const unread of unreads) {
        if (this.has(unread._id.channel)) this.#merge(unread);
        else this.getOrCreate(unread._id.channel, unread);
      }
      this.#known[1](true);
    });
  }

  /**
   * Konkord: what Stoat says of a channel already known here (a message came
   * before this answer, or the app connected again): whoever read further
   * wins, and the mentions of both are kept but for the ones read since
   */
  #merge(unread: APIChannelUnread) {
    const id = unread._id.channel;
    const here = this.get(id)!;
    const local = here.lastMessageId;
    const theirs = unread.last_id ?? undefined;
    const localIsNewer = !!local && local > (theirs ?? "");
    // (Stoat's mentions older than its own mark are kept, as on a first
    // start: readMarks.ts tells Stoat again that they are read)
    const mentions = [
      ...(unread.mentions ?? []).filter((m) => !localIsNewer || m > local),
      ...[...here.messageMentionIds].filter((m) => m > (theirs ?? "")),
    ];
    this.updateUnderlyingObject(id, {
      id,
      lastMessageId: localIsNewer ? local : theirs,
      messageMentionIds: new ReactiveSet(mentions),
    });
  }

  /**
   * Clear all unread data
   */
  reset(): void {
    this.updateUnderlyingObject({});
  }

  /**
   * Get or create
   * @param id Id
   * @param data Data
   */
  getOrCreate(id: string, data: APIChannelUnread): ChannelUnread {
    if (this.has(id)) {
      return this.get(id)!;
    } else {
      const instance = new ChannelUnread(this, id);
      this.create(id, "channelUnread", instance, this.client, data);
      return instance;
    }
  }

  /**
   * Get channel unread data for a specific Channel
   * @param channel Channel
   * @returns Unread
   */
  for(channel: Channel): ChannelUnread {
    return this.getOrCreate(channel.id, {
      _id: {
        channel: channel.id,
        user: this.client.user?.id ?? "",
      },
      last_id: null,
      mentions: [],
    });
  }
}
