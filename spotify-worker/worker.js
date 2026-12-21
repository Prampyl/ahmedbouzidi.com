// Cloudflare Worker that tells ahmedbouzidi.com what Ahmed is listening to
// (/now-playing) and which films he watched last (/letterboxd).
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
//   LETTERBOXD_USER  Letterboxd username whose public RSS feed is read (no key needed)

const TOKEN_URL = "https://accounts.spotify.com/api/token";
const API = "https://api.spotify.com/v1/me/player";
const CACHE_SECONDS = 30;
const ERROR_CACHE_SECONDS = 30; // after a failure, wait before asking Spotify again
const FILMS_CACHE_SECONDS = 15 * 60; // the diary changes a few times a week at most
const FILMS_ERROR_CACHE_SECONDS = 5 * 60;
const FILMS_MAX = 3;

let cachedToken = null; // { value, expiresAt } — lives as long as the isolate
// Last answer per route, kept in memory per isolate. caches.default does nothing on
// a *.workers.dev address, so this is what actually limits outgoing calls there.
const memo = {}; // path -> { body, ok, at }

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
    const route = ROUTES[url.pathname];
    if (request.method !== "GET" || !route) {
      return new Response("Not found", { status: 404, headers: cors });
    }

    const body = await lookup(ctx, url, route, () => route.produce(env));
    const headers = { ...cors, "Content-Type": "application/json", "X-Content-Type-Options": "nosniff" };
    if (body === null) {
      return new Response(JSON.stringify({ error: "unavailable" }), {
        status: 502,
        headers: { ...headers, "Cache-Control": "no-store" },
      });
    }
    return new Response(body, { headers: { ...headers, "Cache-Control": `public, max-age=${route.ttl}` } });
  },
};

const ROUTES = {
  "/now-playing": { ttl: CACHE_SECONDS, errorTtl: ERROR_CACHE_SECONDS, produce: nowPlaying },
  "/letterboxd": { ttl: FILMS_CACHE_SECONDS, errorTtl: FILMS_ERROR_CACHE_SECONDS, produce: recentFilms },
};

// One upstream lookup is shared by every visitor for the route's ttl: first from
// this isolate's memory, then from the data centre's cache (custom domains only).
// Returns the JSON body, or null while the upstream is failing.
async function lookup(ctx, url, route, produce) {
  const now = Date.now();
  const path = url.pathname;
  const last = memo[path];
  if (last && now - last.at < (last.ok ? route.ttl : route.errorTtl) * 1000) {
    return last.ok ? last.body : null;
  }

  const cache = caches.default;
  const cacheKey = new Request(`${url.origin}${path}`);
  const hit = await cache.match(cacheKey);
  if (hit) {
    const body = await hit.text();
    memo[path] = { body, ok: true, at: now };
    return body;
  }

  let body;
  try {
    body = JSON.stringify(await produce());
  } catch (err) {
    console.error(err);
    memo[path] = { body: null, ok: false, at: now };
    return null;
  }
  memo[path] = { body, ok: true, at: now };
  ctx.waitUntil(
    cache.put(cacheKey, new Response(body, { headers: { "Cache-Control": `public, max-age=${route.ttl}` } })),
  );
  return body;
}

// --- Letterboxd -------------------------------------------------------------
// The official API is invite-only, but every profile has a public RSS feed of
// its diary. Only the last few films are returned: title, year, rating, liked,
// rewatch, the day it was watched and a link back to Letterboxd.

const XML_ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function xmlText(raw) {
  if (raw == null) return null;
  const cdata = raw.match(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/);
  if (cdata) return cdata[1].trim();
  return raw
    .replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
      if (e[0] === "#") {
        const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : m;
      }
      return XML_ENTITIES[e.toLowerCase()] ?? m;
    })
    .trim();
}

function tag(item, name) {
  const m = item.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`));
  return m ? xmlText(m[1]) : null;
}

function parseFilms(xml, max = FILMS_MAX) {
  const films = [];
  for (const [, item] of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const title = tag(item, "letterboxd:filmTitle");
    if (!title) continue; // lists and other non-film entries
    const link = tag(item, "link") || "";
    const rating = parseFloat(tag(item, "letterboxd:memberRating"));
    const year = parseInt(tag(item, "letterboxd:filmYear"), 10);
    films.push({
      title,
      year: Number.isFinite(year) ? year : null,
      rating: Number.isFinite(rating) ? rating : null,
      liked: tag(item, "letterboxd:memberLike") === "Yes",
      rewatch: tag(item, "letterboxd:rewatch") === "Yes",
      watched: tag(item, "letterboxd:watchedDate"),
      url: /^https:\/\/letterboxd\.com\//.test(link) ? link : null,
    });
    if (films.length >= max) break;
  }
  return films;
}

async function recentFilms(env) {
  const user = (env.LETTERBOXD_USER || "").trim();
  if (!/^[A-Za-z0-9_]+$/.test(user)) throw new Error("LETTERBOXD_USER is not set");
  const res = await fetch(`https://letterboxd.com/${user}/rss/`, {
    headers: { Accept: "application/rss+xml, application/xml", "User-Agent": "ahmedbouzidi.com (letterboxd feed reader)" },
  });
  if (!res.ok) throw new Error(`letterboxd rss failed: ${res.status}`);
  return { films: parseFilms(await res.text()), profile: `https://letterboxd.com/${user}/` };
}
