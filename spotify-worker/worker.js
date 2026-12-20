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

let cachedToken = null; // { value, expiresAt } — lives as long as the isolate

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
  cachedToken = { value: data.access_token, expiresAt: Date.now() + data.expires_in * 1000 };
  return cachedToken.value;
}

function shapeTrack(track) {
  if (!track || !track.name) return null;
  const images = (track.album && track.album.images) || [];
  // Spotify lists images largest first; the 300px one is plenty for a widget.
  const art = images.find((i) => i.width && i.width <= 300) || images[images.length - 1];
  return {
    title: track.name,
    artist: (track.artists || []).map((a) => a.name).join(", "),
    album: track.album ? track.album.name : "",
    albumArt: art ? art.url : null,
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
    headers["Access-Control-Allow-Methods"] = "GET, OPTIONS";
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

    // Share one Spotify lookup across every visitor for CACHE_SECONDS.
    const cache = caches.default;
    const cacheKey = new Request(`${url.origin}/now-playing`);
    let body;
    const hit = await cache.match(cacheKey);
    if (hit) {
      body = await hit.text();
    } else {
      try {
        body = JSON.stringify(await nowPlaying(env));
      } catch (err) {
        console.error(err);
        return new Response(JSON.stringify({ error: "unavailable" }), {
          status: 502,
          headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
        });
      }
      ctx.waitUntil(
        cache.put(
          cacheKey,
          new Response(body, { headers: { "Cache-Control": `public, max-age=${CACHE_SECONDS}` } }),
        ),
      );
    }

    return new Response(body, {
      headers: {
        ...cors,
        "Content-Type": "application/json",
        "Cache-Control": `public, max-age=${CACHE_SECONDS}`,
      },
    });
  },
};
