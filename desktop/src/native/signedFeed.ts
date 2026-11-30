import { createPublicKey, verify } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * Konkord: the update list (Squirrel's RELEASES: each package's SHA1, address
 * and size) is signed on the publisher's PC. The packages are
 * on GitHub but the list is on our server: whoever took the server could point
 * every installed app at a program of theirs. Squirrel itself takes the list
 * from a small server of the app's own (127.0.0.1) that hands it over only
 * when the signature checks; Squirrel then refuses any package whose SHA1
 * isn't the signed one. No signature, a wrong one or no answer: no update
 * (the app opens as it is and checks again later).
 */
export const UPDATE_PUBLIC_KEYS = [
  // in use
  `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAnm2PkrZe5t2nNdUpZv6TL2MiO4K2B54tjBjDe1ErtS4=
-----END PUBLIC KEY-----
`,
  // spare, kept only offline: the first one lost or leaked,
  // a version signed with this one brings a new pair
  `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAYQiONcLKq+LwHnlnTFhGH8WTpxyjC/XSNNBk9TH60wQ=
-----END PUBLIC KEY-----
`,
];

/** RELEASES is a few lines; anything bigger isn't ours */
const MAX_LIST_BYTES = 64 * 1024;
const FETCH_TIMEOUT_MS = 15_000;

/** Whether `signature` (base64 Ed25519) is by one of our keys for exactly these bytes */
export function signedListOk(
  list: Uint8Array,
  signature: string,
  publicKeyPems: string[] = UPDATE_PUBLIC_KEYS,
) {
  const bytes = Buffer.from(signature.trim(), "base64");
  if (bytes.length !== 64) return false;
  return publicKeyPems.some((pem) => {
    try {
      return verify(null, list, createPublicKey(pem), bytes);
    } catch {
      return false;
    }
  });
}

/** whether version a is newer than b ("0.3.10" > "0.3.9") */
function newer(a: string, b: string) {
  const x = a.split(".").map(Number);
  const y = b.split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d > 0;
  }
  return false;
}

/**
 * The newest version in a RELEASES (lines "SHA1 name-1.2.3-full.nupkg size").
 * An old list, though signed, would take the apps back to a version with holes
 */
export function newestInList(list: Uint8Array) {
  let newest: string | undefined;
  const text = Buffer.from(list).toString("utf8");
  for (const m of text.matchAll(/-(\d+(?:\.\d+)+)-(?:full|delta)\.nupkg/g)) {
    if (!newest || newer(m[1], newest)) newest = m[1];
  }
  return newest;
}

/**
 * The full package of the newest version in a RELEASES, with its size: what
 * Squirrel downloads (the splash shows the progress from it)
 */
export function newestPackage(list: Uint8Array) {
  const version = newestInList(list);
  if (!version) return undefined;
  const text = Buffer.from(list).toString("utf8");
  for (const line of text.split("\n")) {
    const [, address, size] = line.trim().split(/\s+/);
    const name = address?.split("/").pop();
    if (name?.endsWith(`-${version}-full.nupkg`) && Number(size) > 0)
      return { name, size: Number(size), version };
  }
  return undefined;
}

type Fetch = (url: string, init: { signal: AbortSignal }) => Promise<Response>;

async function download(fetchImpl: Fetch, url: string) {
  const response = await fetchImpl(url, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  // read up to the limit only: a server sending gigabytes can't fill memory
  if (Number(response.headers.get("content-length") ?? 0) > MAX_LIST_BYTES)
    throw new Error(`too big ${url}`);
  const reader = response.body?.getReader();
  if (!reader) return new Uint8Array();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_LIST_BYTES) {
      void reader.cancel().catch(() => {});
      throw new Error(`too big ${url}`);
    }
    parts.push(value);
  }
  return new Uint8Array(Buffer.concat(parts));
}

/**
 * Start the app's own feed for Squirrel. `remote` is our server's folder with
 * RELEASES and RELEASES.sig; the returned url goes to autoUpdater.setFeedURL
 */
export async function startSignedFeed(
  remote: string,
  options: {
    fetch?: Fetch;
    publicKeyPems?: string[];
    /** this app's version: a list only older than it is refused */
    currentVersion?: string;
    log?: (line: string) => void;
    /** each list handed to Squirrel */
    onList?: (list: Uint8Array) => void;
  } = {},
) {
  const fetchImpl = options.fetch ?? (fetch as Fetch);
  const log = options.log ?? (() => {});
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://localhost").pathname;
    if (req.method !== "GET" || !path.endsWith("/RELEASES")) {
      res.writeHead(404).end();
      return;
    }
    // fresh copies, never a cached list paired with another signature
    const fresh = `t=${Date.now()}`;
    void Promise.all([
      download(fetchImpl, `${remote}/RELEASES?${fresh}`),
      download(fetchImpl, `${remote}/RELEASES.sig?${fresh}`),
    ])
      .then(([list, signature]) => {
        if (
          !signedListOk(
            list,
            Buffer.from(signature).toString("utf8"),
            options.publicKeyPems,
          )
        ) {
          log("update: the list's signature doesn't check, no update");
          res.writeHead(502).end();
          return;
        }
        const newest = newestInList(list);
        if (
          options.currentVersion &&
          (!newest || newer(options.currentVersion, newest))
        ) {
          log(`update: the list is older than this app (${newest}), no update`);
          res.writeHead(502).end();
          return;
        }
        options.onList?.(list);
        res
          .writeHead(200, { "Content-Type": "text/plain" })
          .end(Buffer.from(list));
      })
      .catch((error: unknown) => {
        log(`update: list not fetched (${(error as Error).message})`);
        res.writeHead(502).end();
      });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/feed`,
    close: () => server.close(),
  };
}
