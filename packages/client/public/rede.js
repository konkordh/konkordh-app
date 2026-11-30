// Konkord: the network test page (rede.html). Left open, it measures every
// few minutes what kind of network this is for direct (P2P) links, which
// streams depend on, and tries a direct link (a data channel, a few bytes)
// with every other open copy of this page. Results go to our voice server,
// which keeps only the first half of
// an address. The two pages of a try see each other's public address, as in
// any direct link: so only pages opened with the link's key take part.
// ?k=<key> ?n=<nickname> ?eco=1 (mobile data: everything less often)
(() => {
  "use strict";

  const API = "/voice-api/nettest";
  const GOOGLE = "stun:stun.l.google.com:19302";
  const CLOUDFLARE = "stun:stun.cloudflare.com:3478";
  const IPV6_ECHO = ["https://ipv6.icanhazip.com", "https://api6.ipify.org"];

  const params = new URLSearchParams(location.search);
  const connection = navigator.connection;
  const eco =
    params.has("eco") ||
    connection?.type === "cellular" ||
    connection?.saveData === true;
  const BEAT_MS = eco ? 45_000 : 20_000;
  const FAST_BEAT_MS = 2_000;
  const SOLO_MS = eco ? 10 * 60_000 : 5 * 60_000;
  const GATHER_MS = 5_000;
  /** a try's own gathering: slow mobile data takes longer to answer */
  const PAIR_GATHER_MS = 8_000;
  const PAIR_MS = 25_000;

  const $ = (id) => document.getElementById(id);
  const store = {
    get(key) {
      try {
        return localStorage.getItem(`konkord.rede.${key}`);
      } catch {
        return null;
      }
    },
    set(key, value) {
      try {
        localStorage.setItem(`konkord.rede.${key}`, value);
      } catch {
        // private window: a new id next time
      }
    },
  };

  // a new id each time the page opens: a reloaded page starts clean, and
  // the server drops the old one (two pages per address at most)
  const id = btoa(
    String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))),
  )
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  const mobile = /Android|iPhone|iPad/i.test(navigator.userAgent);
  const nameInput = $("name");
  const nickname = (text) =>
    (text ?? "")
      .replace(/[^\p{L}\p{N} ._-]/gu, "")
      .trim()
      .slice(0, 24);
  nameInput.value =
    nickname(params.get("n")) ||
    nickname(store.get("name")) ||
    `${mobile ? "Celular" : "PC"} ${Math.floor(10 + Math.random() * 90)}`;
  // the key that came in the link (kept, so the page can be reopened bare)
  const key = /^[A-Za-z0-9_-]{16,64}$/.test(params.get("k") ?? "")
    ? params.get("k")
    : store.get("key");
  if (key) store.set("key", key);
  let denied = !key;
  nameInput.addEventListener("change", () =>
    store.set("name", nameInput.value),
  );
  store.set("name", nameInput.value);

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const clock = () =>
    new Date().toLocaleTimeString("pt-BR", {
      hour: "2-digit",
      minute: "2-digit",
    });

  // ---- what this network is like, measured alone ----

  const address = (candidate) => candidate.split(" ")[4] ?? "";
  const kindOf = (candidate) => {
    const parts = candidate.split(" ");
    const type = parts[parts.indexOf("typ") + 1] ?? "?";
    const at = address(candidate);
    const family = at.endsWith(".local") ? "" : at.includes(":") ? "6" : "4";
    return type + family + (parts[2]?.toLowerCase() === "tcp" ? "tcp" : "");
  };

  /** every candidate one connection finds with these STUN servers */
  async function gather(servers) {
    const pc = new RTCPeerConnection({
      iceServers: servers.map((urls) => ({ urls })),
    });
    const found = [];
    try {
      pc.createDataChannel("konkord-network-test");
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, GATHER_MS);
        pc.onicecandidate = (event) => {
          if (event.candidate) return found.push(event.candidate.candidate);
          clearTimeout(timer);
          resolve();
        };
        pc.createOffer()
          .then((offer) => pc.setLocalDescription(offer))
          .catch(resolve);
      });
    } finally {
      pc.close();
    }
    return found;
  }

  const publicV4 = (candidates) =>
    candidates
      .filter(
        (c) =>
          / typ srflx/.test(c) && !address(c).includes(":") && / udp /i.test(c),
      )
      .map((c) => ({ address: address(c), port: Number(c.split(" ")[5]) }));

  /** this computer's public IPv6 address, if it has one (asked to an IPv6-only address) */
  async function publicV6() {
    for (const url of IPV6_ECHO) {
      try {
        const res = await fetch(url, {
          cache: "no-store",
          signal: AbortSignal.timeout(5000),
        });
        const text = (await res.text()).trim();
        if (/^[0-9a-f:]+$/i.test(text) && text.includes(":")) return text;
      } catch {
        // no IPv6 route, or that address is down: the next one
      }
    }
  }

  let myV6;
  let solo;

  async function measure() {
    const started = performance.now();
    // each server alone, then both from the same port: a network that gives
    // one public port per destination ("symmetric") shows more public
    // addresses with both than with one. (Counting only "both" is fooled by
    // two network cards.) A lost answer from one server can still pass a
    // closed network as open: the tries between pages are what settle it.
    const [google, cloudflare, v6] = await Promise.all([
      gather([GOOGLE]),
      gather([CLOUDFLARE]),
      publicV6(),
    ]);
    const both = await gather([GOOGLE, CLOUDFLARE]);
    const one = Math.max(publicV4(google).length, publicV4(cloudflare).length);
    const answered = [publicV4(google), publicV4(cloudflare)].filter(
      (l) => l.length,
    ).length;
    const mapped = publicV4(both);
    const ipv4 = !mapped.length
      ? "none"
      : answered < 2
        ? "unknown"
        : mapped.length > one
          ? "symmetric"
          : "open";
    const hostPorts = new Set(
      both
        .filter((c) => / typ host/.test(c))
        .map((c) => Number(c.split(" ")[5])),
    );
    const first = mapped[0]?.address ?? "";
    myV6 = v6;
    solo = {
      ipv4,
      ipv6: !!v6,
      v4net: first.split(".").slice(0, 2).join("."),
      v6net: v6 ? v6.split(":").slice(0, 2).join(":") : undefined,
      ports: mapped.map((m) => m.port).join(","),
      kept: mapped.some((m) => hostPorts.has(m.port)),
      candidates: [...new Set(both.map(kindOf))].sort().join(","),
      // "cellular", "wifi", "ethernet" where the browser says (Android)
      net: connection?.type || undefined,
      ms: Math.round(performance.now() - started),
    };
    showSolo();
    return solo;
  }

  function showSolo() {
    const verdict = $("verdict");
    const [text, tone, explain] =
      solo.ipv4 === "none" && !solo.ipv6
        ? [
            "Esta rede bloqueia ligações diretas",
            "bad",
            "Nenhum servidor de teste respondeu. É comum em rede de escola ou empresa. Só um repassador faz a live chegar aqui.",
          ]
        : solo.ipv4 === "symmetric"
          ? [
              solo.ipv6
                ? "Rede fechada, mas com IPv6"
                : "Rede fechada para ligação direta",
              "warn",
              solo.ipv6
                ? "No endereço antigo (IPv4) a sua internet troca de porta a cada destino, e a ligação direta falha com outras redes fechadas. Com quem também tem IPv6, liga direto."
                : "A sua internet troca de porta a cada destino. A ligação direta só fecha com quem tem a rede bem aberta; com os outros, precisa de um repassador.",
            ]
          : solo.ipv4 === "open"
            ? [
                "Rede boa para ligação direta",
                "ok",
                "A sua internet usa a mesma porta para todos os destinos: liga direto com quase todo mundo.",
              ]
            : [
                "Não deu para medir direito",
                "warn",
                "Só um dos servidores de teste respondeu. Vou tentar de novo sozinho.",
              ];
    verdict.textContent = text;
    verdict.className = tone;
    $("explain").textContent = explain;
    const rows = [
      ["IPv6 (endereço novo)", solo.ipv6 ? `tem (${solo.v6net}:…)` : "não tem"],
      [
        "IPv4 (endereço antigo)",
        solo.ipv4 === "none" ? "sem resposta" : `${solo.v4net}.x.x`,
      ],
      ["Portas públicas vistas", solo.ports || "nenhuma"],
      [
        "Tipo de conexão",
        { cellular: "dados móveis", wifi: "Wi-Fi", ethernet: "cabo" }[
          solo.net
        ] ??
          solo.net ??
          "o navegador não informa",
      ],
      ["Medido às", `${clock()} (${(solo.ms / 1000).toFixed(1)} s)`],
    ];
    $("details").replaceChildren(
      ...rows.map(([label, value]) => {
        const li = document.createElement("li");
        li.textContent = `${label}: ${value}`;
        return li;
      }),
    );
  }

  // ---- a direct link with another open page ----

  /** round -> text line already shown */
  const pairLines = [];
  let pair; // { round, with, offer, pc, started, signals: [], result, sent }
  let outbox = [];
  let pendingResult;

  function showPair(withName, text, good) {
    pairLines.unshift({ at: clock(), withName, text, good });
    pairLines.splice(30);
    $("pairs").replaceChildren(
      ...pairLines.map((line) => {
        const li = document.createElement("li");
        const what = document.createElement("span");
        what.className = line.good ? "good" : "fail";
        what.textContent = line.text;
        const when = document.createElement("span");
        when.className = "when";
        when.textContent = ` · ${line.at}`;
        li.append(`${line.withName}: `, what, when);
        return li;
      }),
    );
  }

  /** the other page's hidden home addresses, tried as its public IPv6 too */
  const PRIVATE =
    /^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.|fe80:|f[cd][0-9a-f]{2}:|::1$)/i;
  /**
   * What the other page says about where it is, before the browser tries
   * it: only UDP, only public addresses (or hidden home ones, which only
   * mean something on the same network), ports above 1023, at most 20
   */
  function safeSdp(sdp) {
    let kept = 0;
    return sdp
      .split(/\r?\n/)
      .filter((line) => {
        if (!line.startsWith("a=candidate:")) return true;
        const parts = line.split(" ");
        const at = parts[4] ?? "";
        const ok =
          parts[2]?.toLowerCase() === "udp" &&
          Number(parts[5]) > 1023 &&
          (at.endsWith(".local") || !PRIVATE.test(at)) &&
          kept < 20;
        if (ok) kept++;
        return ok;
      })
      .join("\r\n");
  }

  function withV6(sdp, v6) {
    if (!v6 || !myV6) return sdp;
    return sdp.replace(
      /^a=candidate:(\S+) (\d) udp (\d+) \S+\.local (\d+) typ host.*$/gim,
      (line, foundation, component, priority, port) =>
        `${line}\r\na=candidate:${foundation}6 ${component} udp ${Number(priority) - 1} ${v6} ${port} typ host generation 0`,
    );
  }

  const gathered = (pc) =>
    new Promise((resolve) => {
      if (pc.iceGatheringState === "complete") return resolve();
      const timer = setTimeout(resolve, PAIR_GATHER_MS);
      pc.addEventListener("icegatheringstatechange", () => {
        if (pc.iceGatheringState !== "complete") return;
        clearTimeout(timer);
        resolve();
      });
    });

  async function pathOf(pc) {
    const stats = await pc.getStats();
    let chosen;
    stats.forEach((s) => {
      if (s.type === "transport" && s.selectedCandidatePairId)
        chosen = stats.get(s.selectedCandidatePairId);
    });
    stats.forEach((s) => {
      if (
        !chosen &&
        s.type === "candidate-pair" &&
        s.nominated &&
        s.state === "succeeded"
      )
        chosen = s;
    });
    if (!chosen) return {};
    const local = stats.get(chosen.localCandidateId);
    const remote = stats.get(chosen.remoteCandidateId);
    const family = [local, remote].some((c) =>
      (c?.address ?? c?.ip ?? "").includes(":"),
    )
      ? "6"
      : [local, remote].some((c) => /^\d+\./.test(c?.address ?? c?.ip ?? ""))
        ? "4"
        : "";
    const kind = (c) =>
      `${c?.candidateType ?? "?"}${family}${c?.protocol === "tcp" ? "tcp" : ""}`;
    return {
      path: `${kind(local)}>${kind(remote)}`,
      rtt: Math.round((chosen.currentRoundTripTime ?? 0) * 1000),
    };
  }

  const kinds = (sdp) =>
    [
      ...new Set(
        (sdp.match(/^a=candidate:.*$/gm) ?? []).map((line) =>
          kindOf(line.slice(2)),
        ),
      ),
    ]
      .sort()
      .join(",");

  function startPair(info) {
    pair?.pc.close();
    const pc = new RTCPeerConnection({
      iceServers: [{ urls: GOOGLE }, { urls: CLOUDFLARE }],
    });
    const mine = (pair = {
      ...info,
      pc,
      started: performance.now(),
      offered: false,
    });
    const finish = async (ok) => {
      if (mine.done) return;
      mine.done = true;
      const { path, rtt } = ok ? await pathOf(pc).catch(() => ({})) : {};
      const ms = Math.round(
        performance.now() - (mine.linkedAt ?? mine.started),
      );
      pendingResult = {
        round: mine.round,
        ok,
        path,
        rtt,
        ms,
        state: pc.iceConnectionState,
        local: kinds(pc.localDescription?.sdp ?? ""),
        remote: kinds(pc.remoteDescription?.sdp ?? ""),
      };
      const how = !ok
        ? "não ligou direto"
        : /host[46]?>host[46]?/.test(path ?? "") && !/6/.test(path ?? "")
          ? `ligou direto (mesma rede) em ${(ms / 1000).toFixed(1)} s`
          : `ligou direto${/6/.test(path ?? "") ? " por IPv6" : ""} em ${(ms / 1000).toFixed(1)} s`;
      showPair(mine.with, how, ok);
      setTimeout(() => pc.close(), 1500);
      beatSoon();
    };
    const wire = (channel) => {
      channel.onopen = () => {
        channel.send("ping");
      };
      channel.onmessage = (event) => {
        if (event.data === "ping") channel.send("pong");
        void finish(true);
      };
    };
    pc.ondatachannel = (event) => wire(event.channel);
    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === "failed") void finish(false);
    };
    mine.wire = wire;
    // the time to connect counts from when the two pages start talking (the
    // other one may take a while to notice the try, on mobile data)
    mine.arm = () => setTimeout(() => void finish(false), PAIR_MS);
  }

  async function makeOffer() {
    const mine = pair;
    mine.offered = true;
    mine.arm();
    mine.wire(mine.pc.createDataChannel("konkord-network-test"));
    await mine.pc.setLocalDescription(await mine.pc.createOffer());
    await gathered(mine.pc);
    outbox.push({
      round: mine.round,
      type: "offer",
      sdp: mine.pc.localDescription.sdp,
      v6: myV6,
    });
    beatSoon();
  }

  async function onSignal(signal) {
    const mine = pair;
    if (!mine || mine.done || signal.round !== mine.round) return;
    const sdp = withV6(safeSdp(signal.sdp), signal.v6);
    if (signal.type === "offer" && !mine.offer) {
      mine.arm();
      await mine.pc.setRemoteDescription({ type: "offer", sdp });
      mine.linkedAt = performance.now();
      await mine.pc.setLocalDescription(await mine.pc.createAnswer());
      await gathered(mine.pc);
      outbox.push({
        round: mine.round,
        type: "answer",
        sdp: mine.pc.localDescription.sdp,
        v6: myV6,
      });
      beatSoon();
    } else if (signal.type === "answer" && mine.offer) {
      mine.linkedAt = performance.now();
      await mine.pc.setRemoteDescription({ type: "answer", sdp });
    }
  }

  // ---- talking to our server ----

  function showDenied() {
    $("peers").textContent =
      "Para testar com outras pessoas, abra esta página pelo link completo que você recebeu. O teste da sua internet, acima, funciona assim mesmo.";
    $("status").textContent = "";
  }
  if (denied) showDenied();

  let beats = 0;
  let failures = 0;
  let soloToSend;
  let beating = false;
  let nextBeat = 0;
  let nextSolo = 0;

  function beatSoon() {
    nextBeat = 0;
  }

  async function beat() {
    if (beating) return;
    beating = true;
    const signals = outbox.splice(0);
    const result = pendingResult;
    try {
      const res = await fetch(API, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          id,
          key,
          name: nickname(nameInput.value),
          ua: navigator.userAgent.replace(
            /^Mozilla\/5\.0 \(([^)]*)\).*?((Chrome|Firefox|Version)\/[\d.]+).*$/,
            "$1 $2",
          ),
          solo: soloToSend,
          signals: signals.length ? signals : undefined,
          result,
        }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const answer = await res.json();
      beats++;
      failures = 0;
      soloToSend = undefined;
      if (pendingResult === result) pendingResult = undefined;
      if (answer.denied) {
        denied = true;
        showDenied();
      } else if (answer.off || answer.full) {
        $("peers").textContent = answer.off
          ? "O teste entre pessoas está desligado no servidor agora."
          : "Muita gente testando agora; tento de novo em instantes.";
      } else {
        const peers = answer.peers ?? [];
        $("peers").textContent = peers.length
          ? `Com a página aberta agora: ${peers.join(", ")}.`
          : "Ninguém mais com a página aberta agora. Fique com ela aberta: o teste roda quando alguém entrar.";
        if (answer.pair && answer.pair.round !== pair?.round)
          startPair(answer.pair);
        if (answer.pair?.ready && pair?.offer && !pair.offered && !pair.done)
          void makeOffer().catch(() => {});
        for (const signal of answer.signals ?? [])
          void onSignal(signal).catch(() => {});
        if (!answer.pair && pair && !pair.done) {
          // the server gave this try up (the other page left)
          pair.done = true;
          pair.pc.close();
        }
      }
      $("status").textContent =
        `Última conversa com o servidor: ${clock()} · ${beats} no total${eco ? " · modo economia de dados" : ""}`;
    } catch {
      failures++;
      outbox.unshift(...signals);
      $("status").textContent =
        "Sem resposta do servidor do Konkordh agora (tento de novo sozinho). O teste da sua internet acima vale assim mesmo.";
    } finally {
      beating = false;
    }
  }

  async function tick() {
    const now = Date.now();
    // not in the middle of a try: measuring takes seconds, and the try's
    // messages would wait for it
    if (now >= nextSolo && !(pair && !pair.done)) {
      nextSolo = now + SOLO_MS;
      try {
        soloToSend = await measure();
      } catch {
        nextSolo = now + 30_000;
      }
      beatSoon();
    }
    if (!denied && Date.now() >= nextBeat) {
      const busy = pair && !pair.done;
      // a server that isn't answering is asked less and less (mobile data)
      const wait = busy ? FAST_BEAT_MS : BEAT_MS * Math.min(1 + failures, 6);
      nextBeat = Date.now() + wait;
      await beat();
    }
  }

  // a hidden tab's own timers run once a minute; a worker's keep their pace
  let ticking = false;
  const onTick = () => {
    if (ticking) return;
    ticking = true;
    void tick().finally(() => (ticking = false));
  };
  try {
    const url = URL.createObjectURL(
      new Blob(["setInterval(() => postMessage(0), 1000);"], {
        type: "text/javascript",
      }),
    );
    new Worker(url).onmessage = onTick;
  } catch {
    setInterval(onTick, 1000);
  }
  onTick();

  // the phone's screen stays on while the page shows
  const keepAwake = () => navigator.wakeLock?.request("screen").catch(() => {});
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      keepAwake();
      // back on screen (or on another network): measure now
      nextSolo = Math.min(nextSolo, Date.now() + 2000);
    }
  });
  keepAwake();
  connection?.addEventListener?.(
    "change",
    () => (nextSolo = Date.now() + 3000),
  );
  addEventListener("online", () => (nextSolo = Date.now() + 3000));

  $("copy").addEventListener("click", async () => {
    const text = [
      `Teste de rede Konkordh · ${nameInput.value} · ${new Date().toLocaleString("pt-BR")}`,
      $("verdict").textContent,
      ...[...$("details").children].map((li) => li.textContent),
      ...pairLines.map((l) => `${l.withName}: ${l.text} (${l.at})`),
      navigator.userAgent,
    ].join("\n");
    try {
      await navigator.clipboard.writeText(text);
      $("copy").textContent = "Copiado!";
    } catch {
      prompt("Copie o texto:", text);
    }
    await sleep(2000);
    $("copy").textContent = "Copiar resultado";
  });
})();
