/**
 * Relay Kick Centrifugo → clientes locales.
 * Fija Origin: https://kick.com (obligatorio; Cordova/localhost reciben 403).
 *
 * Uso: node server/kick-relay.js
 * Health: GET http://127.0.0.1:8787/health
 */
"use strict";

const http = require("http");
const crypto = require("crypto");
const { WebSocketServer, WebSocket } = require("ws");

const PORT = Number(process.env.PORT || 8787);
const CHANNEL_ID = String(process.env.KICK_CHANNEL_ID || "83648359");
const CHATROOM_ID = String(process.env.KICK_CHATROOM_ID || "83359453");
const KICK_ORIGIN = "https://kick.com";
const REALTIME_BASE = "https://web.kick.com/api/v1/realtime";

const clients = new Set();
let kickWs = null;
let kickStatus = "idle";
let kickRetry = 0;
let kickRetryTimer = null;
let kickClosed = false;
let msgId = 1;

function log(...args) {
  console.log("[kick-relay]", ...args);
}

function broadcast(obj) {
  const raw = JSON.stringify(obj);
  for (const c of clients) {
    if (c.readyState === WebSocket.OPEN) c.send(raw);
  }
}

function setStatus(status, detail) {
  kickStatus = status;
  const payload = { type: "status", status };
  if (detail) payload.detail = detail;
  broadcast(payload);
  log("status:", status, detail || "");
}

function kickHeaders(extra) {
  return Object.assign(
    {
      Origin: KICK_ORIGIN,
      Referer: KICK_ORIGIN + "/",
      Accept: "application/json",
      "Content-Type": "application/json",
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    },
    extra || {}
  );
}

async function postJson(url, body) {
  const res = await fetch(url, {
    method: "POST",
    headers: kickHeaders(),
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch (e) {
    throw new Error("HTTP " + res.status + " (no JSON): " + text.slice(0, 200));
  }
  if (!res.ok) {
    throw new Error("HTTP " + res.status + ": " + text.slice(0, 300));
  }
  return json;
}

async function obtainKickSession() {
  const clientId = crypto.randomUUID();
  const clientBody = {
    client: { id: clientId, type: "web" },
    capabilities: { accepted_providers: [{ provider: "centrifugo" }] },
  };

  let connJson;
  try {
    connJson = await postJson(
      REALTIME_BASE + "/channels/" + CHANNEL_ID + "/chat/connection",
      clientBody
    );
  } catch (err) {
    log("channel connection failed, trying general:", err.message);
    connJson = await postJson(REALTIME_BASE + "/connection", clientBody);
  }

  const connections =
    (connJson && connJson.data && connJson.data.connections) || [];
  const centrifugo = connections.find(function (c) {
    return c && c.provider === "centrifugo" && c.credentials && c.credentials.url;
  });
  if (!centrifugo) {
    throw new Error("Sin URL Centrifugo en respuesta: " + JSON.stringify(connJson).slice(0, 400));
  }
  const wsUrl = centrifugo.credentials.url;

  const authJson = await postJson(REALTIME_BASE + "/auth/connection", {
    client_id: clientId,
  });
  const token =
    authJson && authJson.data && authJson.data.token
      ? authJson.data.token
      : null;
  if (!token) {
    throw new Error("Sin token en auth/connection");
  }

  return { clientId, wsUrl, token };
}

function nextId() {
  return msgId++;
}

function sendKick(obj) {
  if (kickWs && kickWs.readyState === WebSocket.OPEN) {
    kickWs.send(JSON.stringify(obj));
  }
}

function normalizeChat(eventData) {
  let parsed = eventData;
  if (typeof parsed === "string") {
    try {
      parsed = JSON.parse(parsed);
    } catch (e) {
      return null;
    }
  }
  if (!parsed) return null;

  const sender = parsed.sender || {};
  const identity = sender.identity || {};
  const color = identity.color || "#53FC18";
  const text = parsed.content || parsed.message || "";
  if (!text) return null;

  return {
    platform: "kick",
    id: String(
      parsed.id ||
        "kick-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8)
    ),
    user: sender.username || sender.slug || "anon",
    color: color,
    text: text,
    ts: Date.now(),
  };
}

function handleKickPublication(pub) {
  if (!pub) return;
  let data = pub.data;
  if (typeof data === "string") {
    try {
      data = JSON.parse(data);
    } catch (e) {
      return;
    }
  }
  if (!data) return;

  const eventName = data.event || (pub.tags && pub.tags.event);
  if (
    eventName !== "App\\Events\\ChatMessageEvent" &&
    eventName !== "App\\Events\\ChatMessageSent"
  ) {
    return;
  }

  const msg = normalizeChat(data.data);
  if (msg) broadcast(msg);
}

function handleKickFrame(raw) {
  const text = String(raw);
  if (text === "{}" || text.trim() === "{}") {
    sendKick({});
    return;
  }

  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    let msg;
    try {
      msg = JSON.parse(line);
    } catch (e) {
      continue;
    }

    if (msg && Object.keys(msg).length === 0) {
      sendKick({});
      continue;
    }

    if (msg.push) {
      const push = msg.push;
      if (push.pub) handleKickPublication(push.pub);
      if (push.disconnect) {
        log("Kick disconnect push:", JSON.stringify(push.disconnect));
      }
      continue;
    }

    if (msg.pub) {
      handleKickPublication(msg.pub);
      continue;
    }

    if (msg.id === 1 && msg.connect) {
      log("Centrifugo connect OK", {
        client: msg.connect.client,
        version: msg.connect.version,
        ttl: msg.connect.ttl,
        ping: msg.connect.ping,
      });
      const channel = "chatrooms." + CHATROOM_ID + ".v2";
      sendKick({ id: nextId(), subscribe: { channel: channel } });
      continue;
    }

    if (msg.subscribe !== undefined && !msg.error) {
      log("Centrifugo subscribe OK → chatrooms." + CHATROOM_ID + ".v2");
      kickRetry = 0;
      setStatus("connected");
      continue;
    }

    if (msg.error) {
      log("Centrifugo error:", JSON.stringify(msg.error));
      setStatus("error", msg.error.message || "centrifugo error");
    }
  }
}

function closeKickSocket() {
  if (kickWs) {
    try {
      kickWs.onopen = null;
      kickWs.onmessage = null;
      kickWs.onerror = null;
      kickWs.onclose = null;
      kickWs.close();
    } catch (e) {}
    kickWs = null;
  }
}

function scheduleKickReconnect() {
  if (kickClosed || clients.size === 0) return;
  if (kickRetryTimer) clearTimeout(kickRetryTimer);
  const delay = Math.min(30000, 1000 * Math.pow(2, kickRetry++));
  setStatus("reconnecting", "retry in " + delay + "ms");
  kickRetryTimer = setTimeout(function () {
    kickRetryTimer = null;
    connectKick().catch(function (err) {
      log("reconnect failed:", err.message);
      setStatus("error", err.message);
      scheduleKickReconnect();
    });
  }, delay);
}

async function connectKick() {
  if (kickClosed || clients.size === 0) return;

  setStatus("connecting");
  closeKickSocket();
  msgId = 1;

  const session = await obtainKickSession();
  log("WS URL:", session.wsUrl);
  log("client_id:", session.clientId);

  await new Promise(function (resolve, reject) {
    const ws = new WebSocket(session.wsUrl, {
      headers: {
        Origin: KICK_ORIGIN,
        Referer: KICK_ORIGIN + "/",
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      },
    });
    kickWs = ws;
    let settled = false;

    const failTimer = setTimeout(function () {
      if (settled) return;
      settled = true;
      reject(new Error("Timeout conectando Centrifugo"));
      try {
        ws.close();
      } catch (e) {}
    }, 15000);

    ws.on("open", function () {
      log("Kick WS open → enviando connect");
      sendKick({
        id: nextId(),
        connect: { token: session.token, name: "js" },
      });
    });

    ws.on("message", function (data) {
      handleKickFrame(data);
      if (!settled && kickStatus === "connected") {
        settled = true;
        clearTimeout(failTimer);
        resolve();
      }
    });

    ws.on("error", function (err) {
      log("Kick WS error:", err.message);
      if (!settled) {
        settled = true;
        clearTimeout(failTimer);
        reject(err);
      }
    });

    ws.on("close", function (code, reason) {
      log("Kick WS closed", code, reason && reason.toString());
      kickWs = null;
      clearTimeout(failTimer);
      if (!settled) {
        settled = true;
        reject(new Error("WS closed before connect (" + code + ")"));
        return;
      }
      if (kickClosed || clients.size === 0) {
        setStatus("disconnected");
        return;
      }
      scheduleKickReconnect();
    });
  });
}

function ensureKick() {
  if (kickClosed) return;
  if (kickWs && (kickWs.readyState === WebSocket.OPEN || kickWs.readyState === WebSocket.CONNECTING)) {
    return;
  }
  if (kickStatus === "connecting" || kickStatus === "reconnecting") return;

  connectKick().catch(function (err) {
    log("connectKick failed:", err.message);
    setStatus("error", err.message);
    scheduleKickReconnect();
  });
}

function stopKickIfIdle() {
  if (clients.size > 0) return;
  kickClosed = true;
  if (kickRetryTimer) {
    clearTimeout(kickRetryTimer);
    kickRetryTimer = null;
  }
  closeKickSocket();
  kickStatus = "idle";
  kickRetry = 0;
  log("sin clientes locales → Kick detenido");
  kickClosed = false;
}

const server = http.createServer(function (req, res) {
  if (req.url === "/health" || req.url === "/health/") {
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("ok");
    return;
  }
  res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("not found");
});

const wss = new WebSocketServer({ server });

wss.on("connection", function (socket) {
  clients.add(socket);
  log("cliente local conectado (" + clients.size + ")");

  socket.send(
    JSON.stringify({
      type: "status",
      status: kickStatus === "connected" ? "connected" : "connecting",
    })
  );

  kickClosed = false;
  ensureKick();

  socket.on("close", function () {
    clients.delete(socket);
    log("cliente local desconectado (" + clients.size + ")");
    stopKickIfIdle();
  });

  socket.on("error", function () {
    clients.delete(socket);
  });
});

server.listen(PORT, "127.0.0.1", function () {
  log("escuchando ws://127.0.0.1:" + PORT);
  log("channel=" + CHANNEL_ID + " chatroom=" + CHATROOM_ID);
  log("health GET http://127.0.0.1:" + PORT + "/health");
});
