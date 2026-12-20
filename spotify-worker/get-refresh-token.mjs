// One-time helper: run it on your own computer to get the Spotify refresh token.
//
//   SPOTIFY_CLIENT_ID=... SPOTIFY_CLIENT_SECRET=... node get-refresh-token.mjs
//
// It opens a tiny server on http://127.0.0.1:8888/callback (add that exact URL as a
// Redirect URI in your Spotify app), prints a link to sign in, and then prints the
// refresh token. Nothing is saved to disk. Needs Node 18 or newer.

import http from "node:http";
import crypto from "node:crypto";

const { SPOTIFY_CLIENT_ID: id, SPOTIFY_CLIENT_SECRET: secret } = process.env;
if (!id || !secret) {
  console.error("Set SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET first.");
  process.exit(1);
}

const REDIRECT = "http://127.0.0.1:8888/callback";
const SCOPES = "user-read-currently-playing user-read-recently-played";
const state = crypto.randomBytes(16).toString("hex");

const authUrl =
  "https://accounts.spotify.com/authorize?" +
  new URLSearchParams({ client_id: id, response_type: "code", redirect_uri: REDIRECT, scope: SCOPES, state });

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, REDIRECT);
  if (url.pathname !== "/callback") return res.writeHead(404).end();
  if (url.searchParams.get("state") !== state) return res.writeHead(400).end("State mismatch, try again.");
  const code = url.searchParams.get("code");
  if (!code) return res.writeHead(400).end(`Spotify said: ${url.searchParams.get("error")}`);

  const tokenRes = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      Authorization: "Basic " + Buffer.from(`${id}:${secret}`).toString("base64"),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: REDIRECT }),
  });
  const data = await tokenRes.json();
  if (!data.refresh_token) {
    res.writeHead(500).end("No refresh token returned. Check the terminal.");
    console.error(data);
  } else {
    res.end("Done. You can close this tab and go back to the terminal.");
    console.log("\nYour refresh token (keep it secret):\n\n" + data.refresh_token + "\n");
  }
  server.close();
});

server.listen(8888, "127.0.0.1", () => {
  console.log("Open this link and approve access:\n\n" + authUrl + "\n");
});
