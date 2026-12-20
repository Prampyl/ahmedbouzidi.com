// Opens a.zoom links (a picture linking to its bigger file) in a full-screen
// view instead of leaving the page. Without JavaScript the link still opens the file.
(function () {
    var dialog, img;

    function build() {
        dialog = document.createElement('dialog');
        dialog.className = 'lightbox';
        dialog.setAttribute('aria-label', 'photo');
        img = document.createElement('img');
        var close = document.createElement('button');
        close.type = 'button';
        close.className = 'lightbox-close';
        close.textContent = 'close';
        dialog.append(img, close);
        // A click anywhere (the photo, the dark around it, or "close") closes it.
        dialog.addEventListener('click', function () { dialog.close(); });
        dialog.addEventListener('close', function () { img.removeAttribute('src'); });
        document.body.append(dialog);
    }

    document.addEventListener('click', function (e) {
        var link = e.target.closest && e.target.closest('a.zoom');
        if (!link || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        if (typeof HTMLDialogElement !== 'function') return; // old browser: just follow the link
        e.preventDefault();
        if (!dialog) build();
        var inner = link.querySelector('img');
        img.alt = inner ? inner.alt : '';
        img.src = link.href;
        dialog.showModal();
    });
})();
