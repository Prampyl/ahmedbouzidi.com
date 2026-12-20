// Cloudflare Worker that tells ahmedbouzidi.com what Ahmed is listening to.
//
// The site is static (GitHub Pages), so the Spotify secrets live here instead
// of in the browser. The worker swaps the stored refresh token for a short-lived
// access token, asks Spotify for the current track (or the last one played),
// and returns a small, public JSON object. Nothing else is exposed.
//
// Secrets (set with `wrangler secret put`):
//   SPOTIFY_CLIENT_ID, SPOTIFY_CLIENT_SECRET, SPOTIFY_REFRESH_TOKEN
// Vars (wrangler.toml):
//   ALLOWED_ORIGINS  comma-separated origins allowed to call it from a browser

const TOKEN_URL = "https://accounts.spotify.com/api/token";
const API = "https://api.spotify.com/v1/me/player";
const CACHE_SECONDS = 30;
const ERROR_CACHE_SECONDS = 30; // after a failure, wait before asking Spotify again

let cachedToken = null; // { value, expiresAt } — lives as long as the isolate
// Last answer, kept in memory per isolate. caches.default does nothing on a
// *.workers.dev address, so this is what actually limits calls to Spotify there.
let memo = null; // { body, ok, at }

async function getAccessToken(env) {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) {
    return cachedToken.value;
  }
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: "Basic " + btoa(`${env.SPOTIFY_CLIENT_ID}:${env.SPOTIFY_CLIENT_SECRET}`),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: env.SPOTIFY_REFRESH_TOKEN,
    }),
  });
  if (!res.ok) throw new Error(`token refresh failed: ${res.status}`);
  const data = await res.json();
  if (data.refresh_token && data.refresh_token !== env.SPOTIFY_REFRESH_TOKEN) {
    // Spotify may rotate the refresh token. The stored secret still works for now,
    // but log it so it can be updated with `wrangler secret put` before it dies.
    console.warn("Spotify returned a new refresh token; update SPOTIFY_REFRESH_TOKEN");
  }
  cachedToken = { value: data.access_token, expiresAt: Date.now() + data.expires_in * 1000 };
  return cachedToken.value;
}

// Only what the site shows: title, artist and a link back to Spotify.
function shapeTrack(track) {
  if (!track || !track.name) return null;
  return {
    title: track.name,
    artist: (track.artists || []).map((a) => a.name).join(", "),
    url: track.external_urls ? track.external_urls.spotify : null,
  };
}

async function nowPlaying(env) {
  const token = await getAccessToken(env);
  const headers = { Authorization: `Bearer ${token}` };

  const current = await fetch(`${API}/currently-playing`, { headers });
  if (current.status === 200) {
    const data = await current.json();
    // Podcasts and ads come back without a track item; fall through to last played.
    if (data.currently_playing_type === "track" && data.item) {
      const track = shapeTrack(data.item);
      if (track) return { isPlaying: !!data.is_playing, ...track };
    }
  } else if (current.status !== 204) {
    throw new Error(`currently-playing failed: ${current.status}`);
  }

  const recent = await fetch(`${API}/recently-played?limit=1`, { headers });
  if (!recent.ok) throw new Error(`recently-played failed: ${recent.status}`);
  const data = await recent.json();
  const item = data.items && data.items[0];
  const track = item && shapeTrack(item.track);
  if (!track) return { isPlaying: false };
  return { isPlaying: false, playedAt: item.played_at, ...track };
}

function corsHeaders(request, env) {
  const origin = request.headers.get("Origin");
  const allowed = (env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  const headers = { Vary: "Origin" };
  if (origin && allowed.includes(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const cors = corsHeaders(request, env);

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (request.method !== "GET" || url.pathname !== "/now-playing") {
      return new Response("Not found", { status: 404, headers: cors });
    }

    const body = await lookup(env, ctx, url);
    const headers = { ...cors, "Content-Type": "application/json", "X-Content-Type-Options": "nosniff" };
    if (body === null) {
      return new Response(JSON.stringify({ error: "unavailable" }), {
        status: 502,
        headers: { ...headers, "Cache-Control": "no-store" },
      });
    }
    return new Response(body, { headers: { ...headers, "Cache-Control": `public, max-age=${CACHE_SECONDS}` } });
  },
};

// One Spotify lookup is shared by every visitor for CACHE_SECONDS: first from
// this isolate's memory, then from the data centre's cache (custom domains only).
// Returns the JSON body, or null while Spotify is failing.
async function lookup(env, ctx, url) {
  const now = Date.now();
  if (memo && now - memo.at < (memo.ok ? CACHE_SECONDS : ERROR_CACHE_SECONDS) * 1000) {
    return memo.ok ? memo.body : null;
  }

  const cache = caches.default;
  const cacheKey = new Request(`${url.origin}/now-playing`);
  const hit = await cache.match(cacheKey);
  if (hit) {
    const body = await hit.text();
    memo = { body, ok: true, at: now };
    return body;
  }

  let body;
  try {
    body = JSON.stringify(await nowPlaying(env));
  } catch (err) {
    console.error(err);
    memo = { body: null, ok: false, at: now };
    return null;
  }
  memo = { body, ok: true, at: now };
  ctx.waitUntil(
    cache.put(cacheKey, new Response(body, { headers: { "Cache-Control": `public, max-age=${CACHE_SECONDS}` } })),
  );
  return body;
}
