(function () {
  "use strict";

  var cfg = window.TCHAT_CONFIG || {};
  var frameKick = document.getElementById("frame-kick");
  var frameTwitch = document.getElementById("frame-twitch");
  var twitchChatPane = document.getElementById("twitch-chat-pane");
  var feedTwitch = document.getElementById("feed-twitch");
  var emptyTwitch = document.getElementById("empty-twitch");
  var statusTwitch = document.getElementById("status-twitch");
  var modeLabel = document.getElementById("mode-label");
  var btnCycle = document.getElementById("btn-cycle-mode");

  var twitchClient = null;
  var messages = [];
  var seen = Object.create(null);
  var stickBottom = true;
  /** "chat" | "stream" */
  var mode = "chat";

  function popoutUrl(platform) {
    var entry = cfg[platform];
    return entry && entry.popoutUrl ? entry.popoutUrl : "";
  }

  function pageParents() {
    var host = window.location.hostname || "localhost";
    if (!host || host === "null") host = "localhost";
    var parents = [host];
    if (host === "localhost" || host === "127.0.0.1") {
      parents.push("localhost", "127.0.0.1");
    }
    return parents.filter(function (p, i, a) {
      return a.indexOf(p) === i;
    });
  }

  function kickChatUrl() {
    return popoutUrl("kick");
  }

  function kickStreamUrl() {
    return (
      (cfg.kick && cfg.kick.playerUrl) ||
      "https://player.kick.com/" +
        encodeURIComponent((cfg.kick && cfg.kick.slug) || "g-ppy") +
        "?autoplay=true"
    );
  }

  function twitchStreamUrl() {
    var channel = (cfg.twitch && cfg.twitch.channel) || "g_ppy1";
    var qs = pageParents()
      .map(function (p) {
        return "parent=" + encodeURIComponent(p);
      })
      .join("&");
    return (
      "https://player.twitch.tv/?channel=" +
      encodeURIComponent(channel) +
      "&" +
      qs +
      "&autoplay=true"
    );
  }

  function applyMode() {
    var isStream = mode === "stream";

    if (modeLabel) {
      modeLabel.textContent = isStream ? "Directo" : "Chat";
    }

    if (frameKick) {
      frameKick.src = isStream ? kickStreamUrl() : kickChatUrl();
      frameKick.title = isStream ? "Kick directo" : "Kick chat";
    }

    if (isStream) {
      if (twitchChatPane) twitchChatPane.hidden = true;
      if (frameTwitch) {
        frameTwitch.hidden = false;
        frameTwitch.src = twitchStreamUrl();
      }
      if (statusTwitch) statusTwitch.hidden = true;
    } else {
      if (frameTwitch) {
        frameTwitch.hidden = true;
        frameTwitch.removeAttribute("src");
      }
      if (twitchChatPane) twitchChatPane.hidden = false;
      if (statusTwitch) statusTwitch.hidden = false;
    }
  }

  function cycleMode() {
    mode = mode === "chat" ? "stream" : "chat";
    applyMode();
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

  function formatCount(n) {
    if (n == null || isNaN(n)) return "—";
    n = Number(n);
    if (n >= 1000000) return (n / 1000000).toFixed(1).replace(/\.0$/, "") + "M";
    if (n >= 10000) return (n / 1000).toFixed(1).replace(/\.0$/, "") + "k";
    return String(n);
  }

  function setStat(id, value) {
    var el = document.getElementById(id);
    if (el) el.textContent = formatCount(value);
  }

  var TWITCH_GQL_CLIENT_ID = "kimne78kx3ncx6brgo4mv6wki5h1ko";

  function refreshKickStats(slug) {
    fetch("https://kick.com/api/v2/channels/" + encodeURIComponent(slug), {
      cache: "no-store",
      headers: { Accept: "application/json" },
    })
      .then(function (r) {
        if (!r.ok) throw new Error("kick " + r.status);
        return r.json();
      })
      .then(function (d) {
        if (!d) return;
        setStat(
          "kick-viewers",
          d.livestream ? Number(d.livestream.viewer_count || 0) : 0
        );
        setStat("kick-followers", Number(d.followers_count || 0));
      })
      .catch(function () {
        fetch("/api/stats/kick?slug=" + encodeURIComponent(slug), {
          cache: "no-store",
        })
          .then(function (r) {
            return r.json();
          })
          .then(function (d) {
            if (!d || d.error) return;
            setStat("kick-viewers", d.viewers);
            setStat("kick-followers", d.followers);
          })
          .catch(function () {});
      });
  }

  function refreshTwitchStats(channel) {
    fetch("https://gql.twitch.tv/gql", {
      method: "POST",
      cache: "no-store",
      headers: {
        "Client-ID": TWITCH_GQL_CLIENT_ID,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        query:
          "query($login:String!){user(login:$login){followers{totalCount}stream{viewersCount}}}",
        variables: { login: channel },
      }),
    })
      .then(function (r) {
        if (!r.ok) throw new Error("twitch " + r.status);
        return r.json();
      })
      .then(function (d) {
        var user = d && d.data && d.data.user;
        if (!user) return;
        setStat(
          "twitch-followers",
          Number((user.followers && user.followers.totalCount) || 0)
        );
        setStat(
          "twitch-viewers",
          user.stream ? Number(user.stream.viewersCount || 0) : 0
        );
      })
      .catch(function () {
        fetch("/api/stats/twitch?channel=" + encodeURIComponent(channel), {
          cache: "no-store",
        })
          .then(function (r) {
            return r.json();
          })
          .then(function (d) {
            if (!d || d.error) return;
            setStat("twitch-viewers", d.viewers);
            setStat("twitch-followers", d.followers);
          })
          .catch(function () {});
      });
  }

  function refreshStats() {
    var kickSlug = (cfg.kick && (cfg.kick.slug || cfg.kick.label)) || "g-ppy";
    var twitchCh = (cfg.twitch && cfg.twitch.channel) || "g_ppy1";
    refreshKickStats(kickSlug);
    refreshTwitchStats(twitchCh);
  }

  function boot() {
    applyMode();

    if (btnCycle) {
      btnCycle.addEventListener("click", function (e) {
        e.preventDefault();
        cycleMode();
      });
    }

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
    refreshStats();
    window.setInterval(refreshStats, 10000);

    document.addEventListener(
      "resume",
      function () {
        applyMode();
        startTwitch();
        refreshStats();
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
