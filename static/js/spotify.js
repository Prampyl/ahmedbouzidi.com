// Fills the Spotify line from the worker. Its room is kept (invisible) while it
// loads, then it either shows or collapses, so a failure never leaves an empty box.
(function () {
    var box = document.getElementById('spotify-widget');
    if (!box) return;
    var endpoint = box.dataset.endpoint;
    var REFRESH_MS = 60000;
    var $ = function (id) { return document.getElementById(id); };

    function ago(iso) {
        var mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
        if (!(mins >= 0)) return 'last played';
        if (mins < 60) return 'played ' + Math.max(mins, 1) + ' min ago';
        var hrs = Math.round(mins / 60);
        if (hrs < 24) return 'played ' + hrs + ' h ago';
        return 'played ' + Math.round(hrs / 24) + ' d ago';
    }

    var SPOTIFY_URL = /^https:\/\/open\.spotify\.com\//;

    function hide() { box.hidden = true; box.classList.remove('is-ready'); }

    function render(d) {
        if (!d || !d.title) { hide(); return; }
        $('spotify-title').textContent = d.title;
        $('spotify-artist').textContent = d.artist || '';
        $('spotify-status').textContent = d.isPlaying ? 'listening' : (d.playedAt ? ago(d.playedAt) : 'last played');
        box.classList.toggle('is-playing', !!d.isPlaying);
        // Only ever link to Spotify, whatever the worker sends.
        $('spotify-link').href = SPOTIFY_URL.test(d.url || '') ? d.url : 'https://open.spotify.com';
        $('spotify-link').setAttribute('aria-label',
            $('spotify-status').textContent + ': ' + d.title + (d.artist ? ' by ' + d.artist : '') + ' (opens Spotify)');
        box.hidden = false;
        box.classList.add('is-ready');
    }

    function load() {
        fetch(endpoint, { headers: { Accept: 'application/json' } })
            .then(function (r) { return r.ok ? r.json() : null; })
            .then(render)
            .catch(hide);
    }

    load();
    setInterval(function () { if (!document.hidden) load(); }, REFRESH_MS);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) load(); });
})();
