# Drop photos here

Put JPG, PNG or WebP files in this folder (sub-folders are fine) and push. That's it.

When the site builds, each photo is:

- turned the right way up (phone rotation is read from the file),
- cropped to an 800 × 800 square for the grid,
- shrunk to at most 2000 px on its long side for the full-screen view,
- converted to WebP, usually 100–400 KB.

Only the resized copies go on the site; the original file in this folder is never published.

**Order:** newest first, using the date the photo was taken (or the file name if it has no date).
To pin photos to the top or write a description for them, list them in `content/photos.md`.

**Size:** the originals live in the git repository, so export them at a reasonable size
(around 2500–3000 px on the long side, a few MB at most) instead of 40 MB camera files.

**iPhone HEIC files** aren't read: export them as JPG first
(Settings › Camera › Formats › Most Compatible makes the iPhone do this by itself).

Uploading from the browser: on GitHub open `assets/photos`, then **Add file › Upload files**.
