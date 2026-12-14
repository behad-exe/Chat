(function () {
  "use strict";

  var cfg = window.TCHAT_CONFIG || {};
  var frameKick = document.getElementById("frame-kick");
  var feedTwitch = document.getElementById("feed-twitch");
  var emptyTwitch = document.getElementById("empty-twitch");
  var statusTwitch = document.getElementById("status-twitch");

  var twitchClient = null;
  var messages = [];
  var seen = Object.create(null);
  var stickBottom = true;

  function popoutUrl(platform) {
    var entry = cfg[platform];
    return entry && entry.popoutUrl ? entry.popoutUrl : "";
  }

  function openExternal(url) {
    if (!url) return;
    if (window.cordova && window.cordova.InAppBrowser) {
      window.cordova.InAppBrowser.open(url, "_blank", "location=yes");
      return;
    }
    var win = window.open(url, "_blank", "noopener,noreferrer");
    if (!win) window.location.href = url;
  }

  function statusLabel(status) {
    switch (status) {
      case "connected":
        return "en vivo";
      case "connecting":
        return "conectando…";
      case "reconnecting":
        return "reconectando…";
      case "error":
        return "error";
      case "disconnected":
        return "desconectado";
      default:
        return status || "—";
    }
  }

  function setTwitchStatus(status) {
    if (!statusTwitch) return;
    statusTwitch.dataset.state = status;
    var el = statusTwitch.querySelector(".status-text");
    if (el) el.textContent = statusLabel(status);
    if (emptyTwitch && messages.length === 0) {
      emptyTwitch.hidden = false;
      if (status === "connected") {
        emptyTwitch.textContent = "Esperando mensajes nuevos…";
      } else if (status === "error") {
        emptyTwitch.textContent = "Error de conexión. Reintentando…";
      } else {
        emptyTwitch.textContent = "Conectando chat en vivo…";
      }
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatTime(ts) {
    return new Date(ts).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  }

  function renderMessage(msg) {
    var row = document.createElement("article");
    row.className = "msg";
    row.dataset.id = msg.id;
    row.innerHTML =
      '<header class="msg__meta">' +
      '<span class="msg__user" style="color:' +
      escapeHtml(msg.color) +
      '">' +
      escapeHtml(msg.user) +
      "</span>" +
      '<time class="msg__time">' +
      formatTime(msg.ts) +
      "</time></header>" +
      '<p class="msg__text">' +
      escapeHtml(msg.text) +
      "</p>";
    return row;
  }

  function onTwitchMessage(msg) {
    if (!msg || !msg.id || seen[msg.id]) return;
    seen[msg.id] = true;
    messages.push(msg);
    if (feedTwitch) feedTwitch.appendChild(renderMessage(msg));
    if (emptyTwitch) emptyTwitch.hidden = true;

    var max = cfg.maxMessages || 250;
    while (messages.length > max) {
      var old = messages.shift();
      delete seen[old.id];
      var node =
        feedTwitch &&
        feedTwitch.querySelector('[data-id="' + CSS.escape(old.id) + '"]');
      if (node) node.remove();
    }

    if (stickBottom && feedTwitch) {
      feedTwitch.scrollTop = feedTwitch.scrollHeight;
    }
  }

  function startTwitch() {
    if (!window.TwitchChat) {
      setTwitchStatus("error");
      return;
    }
    if (twitchClient) twitchClient.disconnect();
    twitchClient = new TwitchChat({
      channel: (cfg.twitch && cfg.twitch.channel) || "g_ppy1",
      url: cfg.twitch && cfg.twitch.ircUrl,
      onMessage: onTwitchMessage,
      onStatus: setTwitchStatus,
    });
    twitchClient.connect();
  }

  function boot() {
    if (frameKick) frameKick.src = popoutUrl("kick");

    var openKick = document.getElementById("open-kick");
    var openTwitch = document.getElementById("open-twitch");
    if (openKick) {
      openKick.addEventListener("click", function (e) {
        e.preventDefault();
        openExternal(popoutUrl("kick"));
      });
    }
    if (openTwitch) {
      openTwitch.addEventListener("click", function (e) {
        e.preventDefault();
        openExternal(popoutUrl("twitch"));
      });
    }

    if (feedTwitch) {
      feedTwitch.addEventListener("scroll", function () {
        stickBottom =
          feedTwitch.scrollHeight -
            feedTwitch.scrollTop -
            feedTwitch.clientHeight <
          80;
      });
    }

    startTwitch();

    document.addEventListener(
      "resume",
      function () {
        if (frameKick) frameKick.src = popoutUrl("kick");
        startTwitch();
      },
      false
    );
  }

  if (window.cordova) {
    document.addEventListener("deviceready", boot, false);
  } else if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
