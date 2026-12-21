// Fills the "watched" lines from the worker's /letterboxd route. Like the Spotify
// line, its room is kept (invisible) while it loads, then it shows or collapses.
(function () {
    var box = document.getElementById('films-widget');
    if (!box) return;
    var list = document.getElementById('films-list');
    var profile = document.getElementById('films-profile');
    var profileItem = profile.parentNode; // the "letterboxd" line, put back after the films
    var LB_URL = /^https:\/\/letterboxd\.com\//;

    function stars(r) {
        if (typeof r !== 'number' || !(r > 0)) return '';
        var full = Math.floor(r);
        return '★'.repeat(full) + (r - full >= 0.5 ? '½' : '');
    }

    function el(tag, cls, text) {
        var n = document.createElement(tag);
        if (cls) n.className = cls;
        if (text) n.textContent = text;
        return n;
    }

    function hide() { box.hidden = true; box.classList.remove('is-ready'); }

    function render(d) {
        var films = d && Array.isArray(d.films) ? d.films.filter(function (f) { return f && f.title; }) : [];
        if (!films.length) { hide(); return; }
        list.textContent = '';
        films.forEach(function (f) {
            var li = el('li', 'film');
            // Only ever link to Letterboxd, whatever the worker sends.
            var a = el('a', 'film-link');
            a.href = LB_URL.test(f.url || '') ? f.url : 'https://letterboxd.com/';
            a.target = '_blank';
            a.rel = 'noopener';
            // Rating first, in a fixed-width column, so the stars line up from film to
            // film and the titles end flush right like the other lines of the column.
            var s = stars(f.rating);
            var meta = el('span', 'film-meta');
            meta.appendChild(el('span', 'film-stars', s));
            if (f.liked) meta.appendChild(el('span', 'film-like', '♥'));
            a.appendChild(meta);
            a.appendChild(el('span', 'film-title', f.title));
            var label = f.title + (f.year ? ' (' + f.year + ')' : '') +
                (s ? ', rated ' + f.rating + ' out of 5' : '') + (f.liked ? ', liked' : '') +
                (f.rewatch ? ', rewatched' : '') + ' (opens Letterboxd)';
            a.setAttribute('aria-label', label);
            if (f.year) a.title = f.title + ' (' + f.year + ')';
            li.appendChild(a);
            list.appendChild(li);
        });
        if (LB_URL.test(d.profile || '')) profile.href = d.profile;
        list.appendChild(profileItem);
        box.hidden = false;
        box.classList.add('is-ready');
    }

    fetch(box.dataset.endpoint, { headers: { Accept: 'application/json' } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(render)
        .catch(hide);
})();
