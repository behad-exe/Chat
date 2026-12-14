/**
 * Diagnóstico temporal: Kick Pusher + Twitch IRC + Kick REST (Node, sin browser).
 * Uso: node scripts/probe-chats.js
 */
"use strict";

const WebSocket = require("ws");

const LISTEN_MS = 8000;
const OLD_PUSHER_KEY = "32cbd69e4b950bf97679";
const NEW_PUSHER_KEY = "34bf7a0ff419a2a775b9";
const CHATROOM_ID = 83359453;
const TWITCH_CHANNEL = "g_ppy";
const KICK_SLUG = "g-ppy";

const summary = {
  pusherOld: null,
  pusherNew: null,
  twitch: null,
  kickChannelApi: null,
  kickChatroomApi: null,
  pusherKeyDiscovery: null,
};

function ts() {
  return new Date().toISOString().slice(11, 23);
}

function log(section, msg) {
  console.log(`[${ts()}] [${section}] ${msg}`);
}

function truncate(s, n) {
  s = String(s);
  return s.length > n ? s.slice(0, n) + "…" : s;
}

function pusherUrl(key) {
  return (
    `wss://ws-us2.pusher.com/app/${key}` +
    `?protocol=7&client=js&version=8.4.0&flash=false`
  );
}

function probePusher(label, key, chatroomId) {
  return new Promise((resolve) => {
    const url = pusherUrl(key);
    const result = {
      label,
      key,
      url,
      connected: false,
      established: false,
      subscribed: false,
      error: null,
      events: [],
      closeCode: null,
      closeReason: null,
    };

    log(label, `conectando ${url}`);
    let ws;
    try {
      ws = new WebSocket(url);
    } catch (err) {
      result.error = String(err && err.message ? err.message : err);
      resolve(result);
      return;
    }

    const timer = setTimeout(() => {
      try {
        ws.close();
      } catch (_) {}
      resolve(result);
    }, LISTEN_MS);

    ws.on("open", () => {
      result.connected = true;
      log(label, "WS open");
    });

    ws.on("message", (data) => {
      const raw = String(data);
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch (_) {
        result.events.push({ raw: truncate(raw, 200) });
        log(label, `raw: ${truncate(raw, 160)}`);
        return;
      }

      result.events.push({
        event: msg.event,
        channel: msg.channel || null,
        dataPreview: truncate(
          typeof msg.data === "string" ? msg.data : JSON.stringify(msg.data),
          180
        ),
      });
      log(
        label,
        `event=${msg.event}` +
          (msg.channel ? ` ch=${msg.channel}` : "") +
          ` data=${truncate(
            typeof msg.data === "string" ? msg.data : JSON.stringify(msg.data),
            120
          )}`
      );

      if (msg.event === "pusher:connection_established") {
        result.established = true;
        const channel = `chatrooms.${chatroomId}.v2`;
        const sub = {
          event: "pusher:subscribe",
          data: { auth: "", channel },
        };
        ws.send(JSON.stringify(sub));
        log(label, `subscribe → ${channel}`);
      }

      if (msg.event === "pusher_internal:subscription_succeeded") {
        result.subscribed = true;
      }

      if (msg.event === "pusher:error") {
        result.error =
          typeof msg.data === "string"
            ? msg.data
            : JSON.stringify(msg.data || msg);
      }

      if (msg.event === "pusher:ping") {
        ws.send(JSON.stringify({ event: "pusher:pong", data: {} }));
      }
    });

    ws.on("error", (err) => {
      result.error = String(err && err.message ? err.message : err);
      log(label, `error: ${result.error}`);
    });

    ws.on("close", (code, reason) => {
      result.closeCode = code;
      result.closeReason = String(reason || "");
      log(label, `close code=${code} reason=${result.closeReason || "(none)"}`);
      clearTimeout(timer);
      resolve(result);
    });
  });
}

function probeTwitch(channel) {
  return new Promise((resolve) => {
    const url = "wss://irc-ws.chat.twitch.tv:443";
    const nick = "justinfan" + Math.floor(1e5 + Math.random() * 9e5);
    const result = {
      connected: false,
      nick,
      joinOk: false,
      pingPong: false,
      error: null,
      lines: [],
      closeCode: null,
    };

    log("twitch", `conectando ${url} as ${nick}`);
    let ws;
    try {
      ws = new WebSocket(url);
    } catch (err) {
      result.error = String(err && err.message ? err.message : err);
      resolve(result);
      return;
    }

    const timer = setTimeout(() => {
      try {
        ws.close();
      } catch (_) {}
      resolve(result);
    }, LISTEN_MS);

    ws.on("open", () => {
      result.connected = true;
      log("twitch", "WS open → CAP/NICK/JOIN");
      ws.send("CAP REQ :twitch.tv/tags twitch.tv/commands");
      ws.send("PASS SCHMOOPIIE");
      ws.send("NICK " + nick);
      ws.send("JOIN #" + channel);
    });

    ws.on("message", (data) => {
      String(data)
        .split(/\r?\n/)
        .forEach((line) => {
          if (!line) return;
          result.lines.push(truncate(line, 220));
          log("twitch", truncate(line, 180));

          if (line.indexOf("PING") === 0) {
            ws.send(line.replace("PING", "PONG"));
            result.pingPong = true;
            log("twitch", "→ PONG");
          }

          // 001 welcome or JOIN confirmation
          if (
            line.includes(" 001 ") ||
            line.includes(`JOIN #${channel}`) ||
            (line.includes(" JOIN ") && line.includes(`#${channel}`))
          ) {
            result.joinOk = true;
          }
          // ROOMSTATE / USERSTATE after join
          if (
            line.includes("ROOMSTATE") ||
            line.includes("USERSTATE") ||
            line.includes("353 ") ||
            line.includes("366 ")
          ) {
            result.joinOk = true;
          }
        });
    });

    ws.on("error", (err) => {
      result.error = String(err && err.message ? err.message : err);
      log("twitch", `error: ${result.error}`);
    });

    ws.on("close", (code, reason) => {
      result.closeCode = code;
      log("twitch", `close code=${code} reason=${String(reason || "")}`);
      clearTimeout(timer);
      resolve(result);
    });
  });
}

async function probeFetch(label, url) {
  const result = {
    url,
    ok: false,
    status: null,
    error: null,
    chatroomId: null,
    bodyPreview: null,
  };
  log(label, `GET ${url}`);
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        "Accept-Language": "en-US,en;q=0.9",
      },
      cache: "no-store",
      redirect: "follow",
    });
    result.status = res.status;
    result.ok = res.ok;
    const text = await res.text();
    result.bodyPreview = truncate(text, 400);
    log(label, `status=${res.status} body=${truncate(text, 160)}`);

    if (res.ok) {
      try {
        const data = JSON.parse(text);
        result.chatroomId =
          (data && data.chatroom && data.chatroom.id) ||
          (data && data.id) ||
          null;
        if (result.chatroomId) {
          log(label, `chatroomId=${result.chatroomId}`);
        }
      } catch (_) {}
    }
  } catch (err) {
    result.error = String(err && err.message ? err.message : err);
    log(label, `error: ${result.error}`);
  }
  return result;
}

async function discoverPusherKey() {
  const result = {
    fromRealtimeApi: null,
    fromHtml: null,
    error: null,
  };

  // 1) POST web.kick.com realtime connection (pusher provider)
  try {
    log("discover", "POST https://web.kick.com/api/v1/realtime/connection");
    const res = await fetch("https://web.kick.com/api/v1/realtime/connection", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        Origin: "https://kick.com",
        Referer: "https://kick.com/",
      },
      body: JSON.stringify({
        client: {
          id: "00000000-0000-4000-8000-000000000001",
          type: "web",
        },
        capabilities: {
          accepted_providers: [{ provider: "pusher" }],
        },
      }),
    });
    const text = await res.text();
    log("discover", `realtime status=${res.status} ${truncate(text, 240)}`);
    if (res.ok) {
      try {
        const data = JSON.parse(text);
        const conns =
          (data && data.data && data.data.connections) ||
          (data && data.connections) ||
          [];
        const pusher = Array.isArray(conns)
          ? conns.find((c) => c && c.provider === "pusher")
          : null;
        if (pusher && pusher.credentials) {
          result.fromRealtimeApi = {
            app_key: pusher.credentials.app_key,
            cluster: pusher.credentials.cluster,
          };
        } else {
          result.fromRealtimeApi = { raw: truncate(text, 500) };
        }
      } catch (e) {
        result.fromRealtimeApi = { parseError: String(e), raw: truncate(text, 300) };
      }
    } else {
      result.fromRealtimeApi = { status: res.status, body: truncate(text, 300) };
    }
  } catch (err) {
    result.error = String(err && err.message ? err.message : err);
    log("discover", `realtime error: ${result.error}`);
  }

  // 2) Scan HTML / next data for app key patterns
  try {
    log("discover", "GET https://kick.com/g-ppy (HTML scan)");
    const res = await fetch("https://kick.com/g-ppy", {
      headers: {
        Accept: "text/html",
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      },
    });
    const html = await res.text();
    log("discover", `html status=${res.status} len=${html.length}`);
    const keys = new Set();
    const rePusherApp =
      /pusher\.com\/app\/([a-zA-Z0-9]+)|["']app[_-]?key["']\s*[:=]\s*["']([a-zA-Z0-9]{16,})["']|["']([a-f0-9]{20})["']/gi;
    let m;
    while ((m = rePusherApp.exec(html))) {
      const k = m[1] || m[2] || m[3];
      if (k && k.length >= 16) keys.add(k);
    }
    // known keys specifically
    for (const known of [OLD_PUSHER_KEY, NEW_PUSHER_KEY]) {
      if (html.includes(known)) keys.add(known);
    }
    result.fromHtml = {
      status: res.status,
      foundKeys: [...keys],
      mentionsOld: html.includes(OLD_PUSHER_KEY),
      mentionsNew: html.includes(NEW_PUSHER_KEY),
    };
    log(
      "discover",
      `html keys=${JSON.stringify(result.fromHtml.foundKeys)} old=${result.fromHtml.mentionsOld} new=${result.fromHtml.mentionsNew}`
    );
  } catch (err) {
    result.fromHtml = { error: String(err && err.message ? err.message : err) };
    log("discover", `html error: ${result.fromHtml.error}`);
  }

  return result;
}

function printSummary() {
  console.log("\n========== RESUMEN ==========");
  const oldOk =
    summary.pusherOld &&
    summary.pusherOld.established &&
    !String(summary.pusherOld.error || "").includes("4001");
  const newOk =
    summary.pusherNew &&
    summary.pusherNew.established &&
    !String(summary.pusherNew.error || "").includes("4001");

  console.log(
    `Pusher (key vieja ${OLD_PUSHER_KEY}): ${
      oldOk ? "SÍ conecta + established" : "NO / error"
    }` +
      (summary.pusherOld && summary.pusherOld.error
        ? ` | err=${truncate(summary.pusherOld.error, 120)}`
        : "") +
      (summary.pusherOld
        ? ` | sub=${!!summary.pusherOld.subscribed} events=${summary.pusherOld.events.length}`
        : "")
  );
  console.log(
    `Pusher (key nueva ${NEW_PUSHER_KEY}): ${
      newOk ? "SÍ conecta + established" : "NO / error"
    }` +
      (summary.pusherNew && summary.pusherNew.error
        ? ` | err=${truncate(summary.pusherNew.error, 120)}`
        : "") +
      (summary.pusherNew
        ? ` | sub=${!!summary.pusherNew.subscribed} events=${summary.pusherNew.events.length}`
        : "")
  );
  console.log(
    `Twitch IRC: ${
      summary.twitch && summary.twitch.connected ? "SÍ conecta" : "NO"
    }` +
      ` | JOIN ok=${!!(summary.twitch && summary.twitch.joinOk)}` +
      ` | PING/PONG=${!!(summary.twitch && summary.twitch.pingPong)}` +
      (summary.twitch && summary.twitch.error
        ? ` | err=${summary.twitch.error}`
        : "") +
      (summary.twitch ? ` | lines=${summary.twitch.lines.length}` : "")
  );

  const apiId =
    (summary.kickChannelApi && summary.kickChannelApi.chatroomId) ||
    (summary.kickChatroomApi && summary.kickChatroomApi.chatroomId) ||
    null;
  console.log(
    `Kick channel API: status=${
      summary.kickChannelApi && summary.kickChannelApi.status
    }` +
      (summary.kickChannelApi && summary.kickChannelApi.error
        ? ` err=${summary.kickChannelApi.error}`
        : "")
  );
  console.log(
    `Kick chatroom API: status=${
      summary.kickChatroomApi && summary.kickChatroomApi.status
    }` +
      (summary.kickChatroomApi && summary.kickChatroomApi.error
        ? ` err=${summary.kickChatroomApi.error}`
        : "")
  );
  console.log(
    `chatroom id confirmado: ${
      apiId || `(fallback config) ${CHATROOM_ID}`
    } | esperado=${CHATROOM_ID}`
  );
  console.log(
    `Pusher key discovery: ${JSON.stringify(summary.pusherKeyDiscovery, null, 2)}`
  );
  console.log("=============================\n");
}

async function main() {
  console.log("=== probe-chats.js ===\n");

  // Parallel-ish: APIs + discovery first (fast), then sockets sequentially to keep logs readable
  summary.kickChannelApi = await probeFetch(
    "kick-api",
    `https://kick.com/api/v2/channels/${KICK_SLUG}`
  );
  summary.kickChatroomApi = await probeFetch(
    "kick-chatroom",
    `https://kick.com/api/v2/channels/${KICK_SLUG}/chatroom`
  );
  summary.pusherKeyDiscovery = await discoverPusherKey();

  summary.pusherOld = await probePusher(
    "pusher-OLD",
    OLD_PUSHER_KEY,
    CHATROOM_ID
  );
  summary.pusherNew = await probePusher(
    "pusher-NEW",
    NEW_PUSHER_KEY,
    CHATROOM_ID
  );
  summary.twitch = await probeTwitch(TWITCH_CHANNEL);

  printSummary();
}

main().catch((err) => {
  console.error("FATAL", err);
  process.exit(1);
});
