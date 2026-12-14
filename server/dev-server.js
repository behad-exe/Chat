/**
 * Sirve www + proxy local de stats Kick/Twitch.
 * Uso: npm start → http://localhost:8080
 */
"use strict";

const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");

const PORT = Number(process.env.PORT || 8080);
const ROOT = path.join(__dirname, "..", "www");
const TWITCH_CLIENT_ID = "kimne78kx3ncx6brgo4mv6wki5h1ko";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
  });
  res.end(body);
}

function httpsJson(url, options) {
  return new Promise(function (resolve, reject) {
    const req = https.request(
      url,
      Object.assign(
        {
          method: "GET",
          headers: {},
        },
        options || {}
      ),
      function (r) {
        let data = "";
        r.on("data", function (c) {
          data += c;
        });
        r.on("end", function () {
          try {
            resolve({ status: r.statusCode, json: JSON.parse(data || "{}") });
          } catch (e) {
            reject(e);
          }
        });
      }
    );
    req.on("error", reject);
    if (options && options.body) req.write(options.body);
    req.end();
  });
}

async function kickStats(slug) {
  const url = "https://kick.com/api/v2/channels/" + encodeURIComponent(slug);
  const { status, json } = await httpsJson(url, {
    headers: {
      Accept: "application/json",
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
    },
  });
  if (status >= 400) throw new Error("Kick HTTP " + status);
  return {
    platform: "kick",
    followers: Number(json.followers_count || 0),
    viewers: json.livestream
      ? Number(json.livestream.viewer_count || 0)
      : 0,
    live: !!json.livestream,
  };
}

async function twitchStats(login) {
  const body = JSON.stringify({
    query:
      'query($login:String!){user(login:$login){followers{totalCount}stream{viewersCount}}}',
    variables: { login: login },
  });
  const { status, json } = await httpsJson("https://gql.twitch.tv/gql", {
    method: "POST",
    headers: {
      "Client-ID": TWITCH_CLIENT_ID,
      "Content-Type": "application/json",
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
    },
    body: body,
  });
  if (status >= 400) throw new Error("Twitch HTTP " + status);
  const user = json && json.data && json.data.user;
  if (!user) throw new Error("Twitch user not found");
  return {
    platform: "twitch",
    followers: Number(
      (user.followers && user.followers.totalCount) || 0
    ),
    viewers: user.stream ? Number(user.stream.viewersCount || 0) : 0,
    live: !!user.stream,
  };
}

const server = http.createServer(async function (req, res) {
  try {
    const u = new URL(req.url || "/", "http://localhost");
    let pathname = decodeURIComponent(u.pathname);

    if (pathname === "/api/stats/kick") {
      const slug = u.searchParams.get("slug") || "g-ppy";
      try {
        sendJson(res, 200, await kickStats(slug));
      } catch (e) {
        sendJson(res, 502, { error: String(e.message || e) });
      }
      return;
    }

    if (pathname === "/api/stats/twitch") {
      const channel = u.searchParams.get("channel") || "g_ppy1";
      try {
        sendJson(res, 200, await twitchStats(channel));
      } catch (e) {
        sendJson(res, 502, { error: String(e.message || e) });
      }
      return;
    }

    if (pathname === "/") pathname = "/index.html";
    const file = path.normalize(path.join(ROOT, pathname));
    if (!file.startsWith(ROOT)) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }
    fs.readFile(file, function (err, data) {
      if (err) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      const ext = path.extname(file).toLowerCase();
      res.writeHead(200, {
        "Content-Type": MIME[ext] || "application/octet-stream",
        "Cache-Control": "no-store",
      });
      res.end(data);
    });
  } catch (e) {
    res.writeHead(500);
    res.end("Error");
  }
});

server.listen(PORT, "127.0.0.1", function () {
  console.log("");
  console.log("Chat → http://localhost:" + PORT);
  console.log("Stats: /api/stats/kick  /api/stats/twitch");
  console.log("");
});
