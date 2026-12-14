(function (global) {
  "use strict";

  var CONNECT_TIMEOUT_MS = 10000;

  function parseIrcTags(raw) {
    if (!raw) return {};
    var tags = {};
    raw.split(";").forEach(function (part) {
      if (!part) return;
      var eq = part.indexOf("=");
      if (eq === -1) {
        tags[part] = true;
        return;
      }
      tags[part.slice(0, eq)] = part.slice(eq + 1);
    });
    return tags;
  }

  function extractPingPayload(line) {
    var m = line.match(/(?:^|\s)PING(?:\s+:?([\s\S]*))?$/i);
    if (!m) return null;
    return m[1] != null ? m[1] : "";
  }

  function TwitchChat(options) {
    this.channel = String(options.channel || "")
      .replace(/^#/, "")
      .toLowerCase();
    this.url = options.url || "wss://irc-ws.chat.twitch.tv:443";
    this.onMessage = options.onMessage || function () {};
    this.onStatus = options.onStatus || function () {};
    this.ws = null;
    this._closed = false;
    this._joined = false;
    this._retry = 0;
    this._retryTimer = null;
    this._connectTimer = null;
  }

  TwitchChat.prototype._clearConnectTimer = function () {
    if (this._connectTimer) {
      clearTimeout(this._connectTimer);
      this._connectTimer = null;
    }
  };

  TwitchChat.prototype._armConnectTimeout = function () {
    var self = this;
    this._clearConnectTimer();
    this._connectTimer = setTimeout(function () {
      self._connectTimer = null;
      if (self._closed || self._joined) return;
      self.onStatus("error");
      if (self.ws) {
        try {
          self.ws.onclose = null;
          self.ws.close();
        } catch (e) {}
        self.ws = null;
      }
      if (!self._closed) {
        self.onStatus("reconnecting");
        self._scheduleReconnect();
      }
    }, CONNECT_TIMEOUT_MS);
  };

  TwitchChat.prototype._markJoined = function () {
    if (this._joined) return;
    this._joined = true;
    this._clearConnectTimer();
    this._retry = 0;
    this.onStatus("connected");
  };

  TwitchChat.prototype.connect = function () {
    var self = this;
    this._closed = false;
    this._joined = false;
    this._clearRetry();
    this._clearConnectTimer();

    if (this.ws) {
      try {
        this.ws.onclose = null;
        this.ws.close();
      } catch (e) {}
      this.ws = null;
    }

    this.onStatus("connecting");
    this._armConnectTimeout();

    var ws;
    try {
      ws = new WebSocket(this.url);
    } catch (err) {
      this.onStatus("error");
      this._scheduleReconnect();
      return;
    }
    this.ws = ws;

    ws.onopen = function () {
      ws.send("CAP REQ :twitch.tv/tags twitch.tv/commands");
      ws.send("PASS SCHMOOPIIE");
      ws.send("NICK justinfan" + Math.floor(1e5 + Math.random() * 9e5));
      ws.send("JOIN #" + self.channel);
    };

    ws.onmessage = function (event) {
      String(event.data)
        .split(/\r?\n/)
        .forEach(function (line) {
          if (!line) return;
          var pingPayload = extractPingPayload(line);
          if (pingPayload !== null) {
            ws.send("PONG :" + pingPayload);
            return;
          }
          if (
            line.indexOf(" 001 ") !== -1 ||
            line.indexOf(" 376 ") !== -1 ||
            line.indexOf(" 366 ") !== -1 ||
            /\sJOIN\s#/.test(line)
          ) {
            self._markJoined();
          }
          self._handleLine(line);
        });
    };

    ws.onerror = function () {
      if (!self._joined) self.onStatus("error");
    };

    ws.onclose = function () {
      self.ws = null;
      self._joined = false;
      self._clearConnectTimer();
      if (self._closed) {
        self.onStatus("disconnected");
        return;
      }
      self.onStatus("reconnecting");
      self._scheduleReconnect();
    };
  };

  TwitchChat.prototype._handleLine = function (line) {
    if (line.indexOf("PRIVMSG") === -1) return;

    var tags = {};
    var rest = line;
    if (rest.charAt(0) === "@") {
      var space = rest.indexOf(" ");
      tags = parseIrcTags(rest.slice(1, space));
      rest = rest.slice(space + 1);
    }

    var userMatch = rest.match(
      /^:([^!\s]+)![^\s]+ PRIVMSG #?[^\s]+ :([\s\S]*)$/
    );
    if (!userMatch) return;

    var display =
      tags["display-name"] && tags["display-name"].length
        ? tags["display-name"]
        : userMatch[1];

    this.onMessage({
      platform: "twitch",
      id:
        tags.id ||
        "tw-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8),
      user: display,
      color: tags.color || "#9146FF",
      text: userMatch[2],
      ts: Date.now(),
    });
  };

  TwitchChat.prototype._scheduleReconnect = function () {
    var self = this;
    this._clearRetry();
    var delay = Math.min(30000, 1000 * Math.pow(2, this._retry++));
    this._retryTimer = setTimeout(function () {
      self.connect();
    }, delay);
  };

  TwitchChat.prototype._clearRetry = function () {
    if (this._retryTimer) {
      clearTimeout(this._retryTimer);
      this._retryTimer = null;
    }
  };

  TwitchChat.prototype.disconnect = function () {
    this._closed = true;
    this._clearRetry();
    this._clearConnectTimer();
    if (this.ws) {
      try {
        this.ws.onclose = null;
        this.ws.close();
      } catch (e) {}
      this.ws = null;
    }
    this._joined = false;
    this.onStatus("disconnected");
  };

  global.TwitchChat = TwitchChat;
})(window);
