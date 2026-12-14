/**
 * Probe rápido: Twitch IRC (TMI) via WebSocket desde Node.
 * Canal: #g_ppy — confirma JOIN en ~8s.
 */
"use strict";

const WebSocket = require("ws");

const CHANNEL = "g_ppy";
const URL = "wss://irc-ws.chat.twitch.tv:443";
const DURATION_MS = 8000;

const nick = "justinfan" + Math.floor(1e5 + Math.random() * 9e5);
let joined = false;
let saw366 = false;
let saw376 = false;
let privmsgCount = 0;
const interesting = [];

function extractPingPayload(line) {
  const m = line.match(/(?:^|\s)PING(?:\s+:?([\s\S]*))?$/i);
  if (!m) return null;
  return m[1] != null ? m[1] : "";
}

console.log(`[probe] connecting ${URL} as ${nick} → #${CHANNEL}`);

const ws = new WebSocket(URL);

const timer = setTimeout(() => {
  console.log("--- resultado ---");
  console.log("joined:", joined);
  console.log("saw 376 (MOTD end):", saw376);
  console.log("saw 366 (NAMES end):", saw366);
  console.log("PRIVMSG count:", privmsgCount);
  if (interesting.length) {
    console.log("líneas clave:");
    interesting.forEach((l) => console.log(" ", l.slice(0, 200)));
  }
  console.log(
    joined
      ? "OK: Twitch IRC funciona desde Node (JOIN confirmado)."
      : "FAIL: no se confirmó JOIN a #" + CHANNEL
  );
  try {
    ws.close();
  } catch (_) {}
  process.exit(joined ? 0 : 1);
}, DURATION_MS);

ws.on("open", () => {
  console.log("[probe] open → CAP / PASS / NICK / JOIN");
  ws.send("CAP REQ :twitch.tv/tags twitch.tv/commands");
  ws.send("PASS SCHMOOPIIE");
  ws.send("NICK " + nick);
  ws.send("JOIN #" + CHANNEL);
});

ws.on("message", (data) => {
  String(data)
    .split(/\r?\n/)
    .forEach((line) => {
      if (!line) return;

      const pingPayload = extractPingPayload(line);
      if (pingPayload !== null) {
        ws.send(pingPayload.length ? "PONG :" + pingPayload : "PONG");
        console.log("[probe] PING → PONG");
        return;
      }

      if (/\s376\s/.test(line)) saw376 = true;
      if (/\s366\s/.test(line)) {
        saw366 = true;
        joined = true;
        interesting.push(line);
        console.log("[probe] JOIN ok (366):", line.slice(0, 160));
      }
      if (/\sJOIN\s+#/i.test(line)) {
        joined = true;
        interesting.push(line);
        console.log("[probe] JOIN:", line.slice(0, 160));
      }
      if (line.indexOf("PRIVMSG") !== -1) {
        privmsgCount++;
        if (privmsgCount <= 3) console.log("[probe] PRIVMSG:", line.slice(0, 160));
      }
      if (/\sNOTICE\s/i.test(line) || /\s001\s/.test(line)) {
        interesting.push(line);
        console.log("[probe]", line.slice(0, 160));
      }
    });
});

ws.on("error", (err) => {
  console.warn("[probe] error:", err.message);
});

ws.on("close", (code, reason) => {
  clearTimeout(timer);
  if (!joined) {
    console.warn("[probe] closed early", code, String(reason || ""));
    console.log("FAIL: socket cerrado sin JOIN");
    process.exit(1);
  }
});
