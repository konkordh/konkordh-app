/**
 * Konkord: what kind of NAT this computer is behind, measured with two STUN
 * servers over a few connections: "easy" (a home router: the same public
 * port for every destination) or "hard" (a carrier NAT: a new port per
 * destination, from a small block or from the whole range). Only measured
 * and counted: it feeds the "Internet e lives" test (internetCheck.ts) and
 * the anonymous count of how direct links go (the N= of the gateway's
 * stats). Two closed networks still don't link directly (no
 * port guessing, twin connections, friends passing streams on, nor a relay
 * server: those viewers will watch through Stoat's voice server).
 */

export type NatInfo = {
  /** easy: one public port for every destination; hard: one per destination */
  kind: "easy" | "hard";
  /** the public IPv4 address */
  address: string;
  /** the lowest and highest public port seen */
  lo: number;
  hi: number;
};

/** A hard NAT's ports within this spread count as a carrier's block */
const MAX_SPREAD = 1024;

/** Connections opened to see the ports (each one shows up to two) */
const PROBES = 6;
const GATHER_MS = 3000;
/** The STUN servers our links use (directStream.ts ICE_SERVERS) */
const STUN: RTCIceServer[] = [
  { urls: ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"] },
];
/** A measure holds this long (the network may change: a laptop moves) */
const KEEP_MS = 10 * 60_000;

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
// (Firefox writes UDP)
const SRFLX = /^a=candidate:\S+ 1 udp \d+ (\S+) (\d+) typ srflx/i;
/**
 * Not on the internet: a home or company network, this computer, a carrier's
 * inside (100.), link-local, multicast and reserved. A message naming
 * one is refused (a NAT always shows a public address)
 */
const NOT_PUBLIC =
  /^(0|10|127|169\.254|192\.168|172\.(1[6-9]|2\d|3[01])|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])|22[4-9]|2[3-5]\d)\./;

/**
 * The NAT from what each connection showed: the public ports each one got,
 * one entry per connection (a port the two STUN servers both saw is listed
 * once by the browser)
 */
export function classify(
  seen: { address: string; ports: number[] }[],
): NatInfo | undefined {
  const all = seen.flatMap((s) => s.ports);
  const address = seen.find((s) => s.ports.length)?.address;
  if (!all.length || !address || !IPV4.test(address)) return;
  // two ways out (a VPN, two internets): no one block of ports to tell
  if (seen.some((s) => s.ports.length && s.address !== address)) return;
  return {
    kind: seen.every((s) => s.ports.length <= 1) ? "easy" : "hard",
    address,
    lo: Math.min(...all),
    hi: Math.max(...all),
  };
}

/**
 * For the anonymous count of how links go: easy, block (a carrier NAT's
 * small block), random (from the whole range) or ?
 */
export function natLabel(nat: NatInfo | undefined) {
  if (!nat) return "?";
  if (nat.kind === "easy") return "easy";
  return nat.hi - nat.lo <= MAX_SPREAD ? "block" : "random";
}

/**
 * Konkord: a carrier that changes the port on each connection,
 * on either side, and the two on different networks: the direct link doesn't
 * connect (all of them failed that day, both ways), so the stream is asked
 * through Stoat at once, while the direct link still tries
 */
export function unlikelyDirect(
  mine: NatInfo | undefined,
  theirs: NatInfo | undefined,
) {
  return (
    !!mine &&
    !!theirs &&
    mine.address !== theirs.address &&
    (mine.kind === "hard" || theirs.kind === "hard")
  );
}

/** The other side's NAT as it came in a message (anything odd: unknown) */
export function readNat(value: unknown): NatInfo | undefined {
  if (!value || typeof value !== "object") return;
  const { kind, address, lo, hi } = value as Record<string, unknown>;
  const port = (n: unknown): n is number =>
    Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 65535;
  const ipv4 = typeof address === "string" && IPV4.exec(address);
  if (
    (kind !== "easy" && kind !== "hard") ||
    !ipv4 ||
    ipv4.slice(1).some((part) => Number(part) > 255) ||
    NOT_PUBLIC.test(address as string) ||
    !port(lo) ||
    !port(hi) ||
    lo > hi
  )
    return;
  return { kind, address: address as string, lo, hi };
}

/** One connection's public ports, as the STUN servers saw them */
async function probe(iceServers: RTCIceServer[]) {
  const pc = new RTCPeerConnection({ iceServers });
  try {
    pc.createDataChannel("konkord-nat");
    await pc.setLocalDescription();
    await new Promise<void>((done) => {
      const timer = setTimeout(done, GATHER_MS);
      pc.onicegatheringstatechange = () => {
        if (pc.iceGatheringState !== "complete") return;
        clearTimeout(timer);
        done();
      };
    });
    const ports: number[] = [];
    let address = "";
    for (const line of pc.localDescription?.sdp.split(/\r?\n/) ?? []) {
      const match = SRFLX.exec(line);
      if (!match || !IPV4.test(match[1])) continue;
      address = match[1];
      ports.push(Number(match[2]));
    }
    return { address, ports };
  } finally {
    pc.close();
  }
}

let measured: { at: number; nat?: NatInfo } | undefined;
let measuring: Promise<NatInfo | undefined> | undefined;

/**
 * This computer's NAT, measured in the background with two STUN servers
 * (both must be listed: one server can't tell easy from hard). Undefined
 * until measured, or when it can't be
 */
export function myNat(iceServers = STUN) {
  if (!measured || Date.now() - measured.at >= KEEP_MS)
    void measureNat(iceServers);
  return measured?.nat;
}

/** The same, waiting for the measure (the "Internet e lives" test) */
export function measureNat(iceServers = STUN): Promise<NatInfo | undefined> {
  if (measured && Date.now() - measured.at < KEEP_MS)
    return Promise.resolve(measured.nat);
  if (typeof RTCPeerConnection === "undefined")
    return Promise.resolve(undefined);
  measuring ??= Promise.all(
    Array.from({ length: PROBES }, () =>
      probe(iceServers).catch(() => ({ address: "", ports: [] })),
    ),
  )
    .then((seen) => {
      const nat = classify(seen);
      // (nothing measured, offline at the time: tried again in a minute)
      measured = { at: Date.now() - (nat ? 0 : KEEP_MS - 60_000), nat };
      if (nat)
        console.info(`[konkord] NAT: ${nat.kind}, ports ${nat.lo}-${nat.hi}`);
      return nat;
    })
    .finally(() => (measuring = undefined));
  return measuring;
}
