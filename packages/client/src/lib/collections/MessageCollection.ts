import type { Message as APIMessage } from "stoat-api";

import { Message } from "../classes/Message.js";
import { MessageEmbed } from "../classes/MessageEmbed.js";
import {
  type HydratedMessage,
  messageHydration,
} from "../hydration/message.js";

import { ClassCollection } from "./Collection.js";

/**
 * Collection of Messages
 */
export class MessageCollection extends ClassCollection<
  Message,
  HydratedMessage
> {
  /**
   * Fetch message by Id
   * @param channelId Channel Id
   * @param messageId Message Id
   * @returns Message
   */
  async fetch(channelId: string, messageId: string): Promise<Message> {
    const message = this.get(messageId);
    if (message && !this.isPartial(messageId)) return message;

    const data = await this.client.api.get(
      `/channels/${channelId as ""}/messages/${messageId as ""}`,
    );

    return this.getOrCreate(data._id, data, false);
  }

  /**
   * Get or create
   * @param id Id
   * @param data Data
   * @param isNew Whether this object is new
   */
  getOrCreate(id: string, data: APIMessage, isNew = false): Message {
    if (this.has(id) && !this.isPartial(id)) {
      return this.get(id)!;
    } else {
      const instance = new Message(this, id);
      this.create(id, "message", instance, this.client, data);
      if (isNew) this.client.emit("messageCreate", instance);
      return instance;
    }
  }

  /**
   * Konkord: a message just fetched. One already here takes what changed in
   * it: edits, reactions, pins and link previews from while the app was
   * disconnected never showed (only what changed is written: the rest of the
   * list isn't drawn again)
   * @param data Data
   */
  fromFetch(data: APIMessage): Message {
    const id = data._id;
    if (!this.has(id) || this.isPartial(id)) return this.getOrCreate(id, data);

    const here = this.getUnderlyingObject(id);
    if (
      +(here.editedAt ?? 0) !== +new Date(data.edited ?? 0) ||
      (here.embeds?.length ?? 0) !== (data.embeds?.length ?? 0) ||
      !!here.pinned !== !!data.pinned
    )
      this.updateUnderlyingObject(id, {
        content: data.content ?? undefined,
        editedAt: data.edited ? new Date(data.edited) : undefined,
        embeds: data.embeds?.map((embed) =>
          MessageEmbed.from(this.client, embed),
        ),
        pinned: data.pinned ?? undefined,
      });

    const reactions = messageHydration.functions.reactions(
      data as never,
      this.client,
    ) as HydratedMessage["reactions"];
    const list = (of: HydratedMessage["reactions"]) =>
      JSON.stringify([...of].map(([emoji, users]) => [emoji, [...users]]));
    if (list(here.reactions) !== list(reactions))
      this.updateUnderlyingObject(id, "reactions", reactions);

    return this.get(id)!;
  }

  /**
   * Get or return partial
   * @param id Id
   */
  getOrPartial(id: string): Message | undefined {
    if (this.has(id)) {
      return this.get(id)!;
    } else if (this.client.options.partials) {
      const instance = new Message(this, id);
      this.create(id, "message", instance, this.client, {
        id,
        partial: true,
      });
      return instance;
    }
  }
}
