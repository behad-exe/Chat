/**
 * Sirve www en http://localhost:8080 (host fijo para el parent del embed Twitch).
 * Uso: npm start
 */
"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");

const PORT = Number(process.env.PORT || 8080);
const ROOT = path.join(__dirname, "..", "www");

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

const server = http.createServer(function (req, res) {
  try {
    const u = new URL(req.url || "/", "http://localhost");
    let pathname = decodeURIComponent(u.pathname);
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
  console.log("TChat → http://localhost:" + PORT);
  console.log("Abre exactamente localhost (no 127.0.0.1) para el embed de Twitch.");
  console.log("");
});
