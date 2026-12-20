// Fills the Spotify sticker from the worker. Stays hidden if the worker is
// unreachable or has nothing to show, so a failure never leaves an empty box.
(function () {
    var box = document.getElementById('spotify-widget');
    if (!box) return;
    var endpoint = box.dataset.endpoint;
    var REFRESH_MS = 60000;
    var $ = function (id) { return document.getElementById(id); };

    function ago(iso) {
        var mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
        if (!(mins >= 0)) return 'Last played';
        if (mins < 60) return 'Played ' + Math.max(mins, 1) + ' min ago';
        var hrs = Math.round(mins / 60);
        if (hrs < 24) return 'Played ' + hrs + ' h ago';
        return 'Played ' + Math.round(hrs / 24) + ' d ago';
    }

    function render(d) {
        if (!d || !d.title) { box.hidden = true; return; }
        $('spotify-title').textContent = d.title;
        $('spotify-artist').textContent = d.artist || '';
        $('spotify-status').textContent = d.isPlaying ? 'Now playing' : (d.playedAt ? ago(d.playedAt) : 'Last played');
        box.classList.toggle('is-playing', !!d.isPlaying);
        if (d.url) $('spotify-link').href = d.url;
        var art = $('spotify-art');
        if (d.albumArt) { art.src = d.albumArt; art.hidden = false; } else { art.hidden = true; }
        $('spotify-link').setAttribute('aria-label',
            $('spotify-status').textContent + ': ' + d.title + (d.artist ? ' by ' + d.artist : '') + ' (opens Spotify)');
        box.hidden = false;
    }

    function load() {
        fetch(endpoint, { headers: { Accept: 'application/json' } })
            .then(function (r) { return r.ok ? r.json() : null; })
            .then(render)
            .catch(function () { box.hidden = true; });
    }

    load();
    setInterval(function () { if (!document.hidden) load(); }, REFRESH_MS);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) load(); });
})();
