/**
 * Konkord: the last picture of a screen capture, kept to be sent again while
 * the screen is still (see SharedEncoder). One for everyone who encodes that
 * capture: Windows' capture stops for good with two of its pictures held. A stream
 * with two encodes (viewers at different sizes) kept one each: once they
 * weren't the same one, no new picture came and everyone watching saw 1 FPS
 * until someone's size changed.
 *
 * A window's capture comes through memory, already at each encode's size, and
 * the same picture at two sizes is two held (measured too: 60 FPS to 0). So
 * only one is kept: the newest, at the biggest size it came in (the small
 * encode can make it smaller, the big one has no use for a small one).
 */
type Picture = Pick<VideoFrame, "timestamp" | "visibleRect"> & {
  clone(): Picture;
  close(): void;
};

/** A picture this much older than the one kept: the capture's clock restarted */
const CLOCK_RESTART_US = 1_000_000;

/** A picture's real pixels ("2560x1440") */
export const realSize = (picture: Pick<VideoFrame, "visibleRect">) =>
  `${picture.visibleRect?.width}x${picture.visibleRect?.height}`;

const width = (picture: Picture) => picture.visibleRect?.width ?? 0;

/** What is kept of one capture */
type Kept = { users: Set<object>; picture?: Picture; at: number };

const kept = new WeakMap<object, Kept>();

/** One encoder's hold on its capture's last picture */
export class LastPicture<P extends Picture = VideoFrame> {
  #kept: Kept;

  constructor(capture: object) {
    let all = kept.get(capture);
    if (!all) {
      all = { users: new Set(), at: 0 };
      kept.set(capture, all);
    }
    this.#kept = all;
  }

  /** The picture kept and when it came (performance.now) */
  get() {
    const { users, picture, at } = this.#kept;
    if (picture && users.has(this)) return { picture: picture as P, at };
  }

  /** This one instead (the caller still closes its own) */
  keep(picture: P, at: number) {
    const all = this.#kept;
    all.users.add(this);
    if (all.picture) {
      const behind = all.picture.timestamp - picture.timestamp;
      // (the other encoder is ahead: its newer one stays, this one's comes)
      if (behind > 0 && behind < CLOCK_RESTART_US) return;
      if (!behind && width(picture) <= width(all.picture)) return;
    }
    this.#drop();
    try {
      all.picture = picture.clone();
      all.at = at;
    } catch {
      // closed meanwhile: none
    }
  }

  /** Not needed here now; the last encoder to say so lets the picture go */
  letGo() {
    if (this.#kept.users.delete(this) && !this.#kept.users.size) this.#drop();
  }

  #drop() {
    this.#kept.picture?.close();
    this.#kept.picture = undefined;
  }
}
