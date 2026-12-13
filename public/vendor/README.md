# Vendored browser dependencies (Q03.1 offline gap)

Pages under `public/between/farm.html`, `public/between/land.html` and `public/foundry/harness/t2/index.html`
load these files from the same origin instead of cdn.jsdelivr.net and fonts.googleapis.com, so the browser
qualification can run with no external network.

Sources are the npm tarballs `three@0.160.0`, `three@0.170.0` and `three-mesh-bvh@0.8.3` (MIT; each `LICENSE`
is kept beside the files), checked against the registry `dist.integrity` below. Only the files the pages import
are kept (the closure of `three/addons/*` used by `farm.js`, `land.js`, `arcade.js` and `harness/t2/page.js`).
Fonts (Marcellus, Atkinson Hyperlegible, Bricolage Grotesque; SIL OFL 1.1) are the woff2 subsets Google Fonts
served for the same CSS URLs the pages used; `fonts/*-fonts.css` is that CSS with the gstatic URLs made local.
`MANIFEST.json` lists the sha256 of every file.

| package | registry dist.integrity (sha512) |
|---|---|
| three@0.160.0 | sha512-DLU8lc0zNIPkM7rH5/e1Ks1Z8tWCGRq6g8mPowdDJpw1CFBJMU7UoJjC6PefXW7z//SSl0b2+GCw14LB+uDhng== |
| three@0.170.0 | sha512-FQK+LEpYc0fBD+J8g6oSEyyNzjp+Q7Ks1C568WWaoMRLW+TkNNWmenWeGgJjV105Gd+p/2ql1ZcjYvNiPZBhuQ== |
| three-mesh-bvh@0.8.3 | sha512-4G5lBaF+g2auKX3P0yqx+MJC6oVt6sB5k+CchS6Ob0qvH0YIhuUk1eYr7ktsIpY+albCqE80/FVQGV190PmiAg== |
