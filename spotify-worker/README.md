# Spotify "now playing" widget

The site is static (GitHub Pages), so it can't hold Spotify secrets. This folder is a
tiny Cloudflare Worker (free plan is plenty) that holds them and returns only the track
you're playing, or the last one you played, as public JSON. The site shows it as one small line in the corner.

Hugo ignores this folder; it is not part of the site build.

## One-time setup (about 15 minutes)

You need Spotify Premium: since February 2026, Spotify only lets Premium accounts
use apps in development mode.

1. **Create a Spotify app.** Go to <https://developer.spotify.com/dashboard>, click
   *Create app*, pick *Web API*, and add this Redirect URI exactly:
   `http://127.0.0.1:8888/callback`. Copy the Client ID and Client Secret.

2. **Get a refresh token.** On your computer, in this folder:

   ```sh
   SPOTIFY_CLIENT_ID=xxx SPOTIFY_CLIENT_SECRET=yyy node get-refresh-token.mjs
   ```

   Open the link it prints, approve, and copy the refresh token from the terminal.
   It only asks for "currently playing" and "recently played" access.

3. **Deploy the worker.** With a free Cloudflare account:

   ```sh
   npx wrangler login
   npx wrangler secret put SPOTIFY_CLIENT_ID
   npx wrangler secret put SPOTIFY_CLIENT_SECRET
   npx wrangler secret put SPOTIFY_REFRESH_TOKEN
   npx wrangler deploy
   ```

   Wrangler prints a URL like `https://ahmed-spotify.<you>.workers.dev`.
   Check `https://ahmed-spotify.<you>.workers.dev/now-playing` in a browser.

4. **Turn the widget on.** In `hugo.toml`, set
   `spotifyNowPlaying = 'https://ahmed-spotify.<you>.workers.dev/now-playing'`
   and push to `main`.

Until step 4, the site looks exactly as before. If the worker is ever down, the
line hides itself.

## Notes

- Each worker instance keeps the last answer in memory for 30 seconds (and waits
  30 seconds after a Spotify error before trying again), and on a custom domain the
  answer is also shared through Cloudflare's cache. The page refreshes the line every
  minute.
- Cloudflare's shared cache does nothing on a `*.workers.dev` address, so for the
  strongest protection serve the worker on your own domain: in the Cloudflare
  dashboard, open the worker, then Settings > Domains & Routes > Add > Custom domain,
  and enter e.g. `spotify.ahmedbouzidi.com` (the domain's DNS must be on Cloudflare).
  Then point `spotifyNowPlaying` in `hugo.toml` at it.
- Only `https://ahmedbouzidi.com` (and `www.`) may call the worker from a browser. To
  test with `hugo server`, add `http://localhost:1313` to `ALLOWED_ORIGINS` in
  `wrangler.toml` and redeploy.
- To revoke access, remove the app at <https://www.spotify.com/account/apps/>.

## Letterboxd: the "watched" lines

The same worker also serves `/letterboxd`: the last three films from the public RSS feed of
the Letterboxd profile set in `LETTERBOXD_USER` (`wrangler.toml`). Letterboxd's API is
invite-only, but the feed needs no key or account, so there is no secret to add.

To turn it on after pulling this change, run `npx wrangler deploy` once in this folder.
Until then `/letterboxd` answers 404 and the lines stay hidden. Check
`https://ahmed-spotify.<you>.workers.dev/letterboxd` in a browser afterwards.

The answer is kept for 15 minutes (5 minutes after a Letterboxd error), so a new diary
entry can take that long to show. To hide the lines, empty `letterboxdRecent` in `hugo.toml`.
