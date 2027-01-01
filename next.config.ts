import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["pdf-parse-new"],
  // Build inputs no server code reads: the Blender studio's tools, its concept pictures and the committed models (the
  // page loads its copies from public/). File tracing pulled them into every function, and api/321/ingest crossed
  // Vercel's 250 MB limit by 0.02 MB when the cave studio added them (bars-engine PR #285).
  // The 321 ingest route also reads files by a computed path, so the build traced public/ (161 MB of art and game builds) into
  // its function on 12 October 2026. It reads only from the Library folder outside the project.
  outputFileTracingExcludes: {
    // public/ontology-game holds the built game pages, which the browser loads and no server code reads. Vercel bundles
    // routes into shared functions, and the one it names api/guidance traced them and crossed the same limit by 0.02 MB
    // when the Big Mind cave joined the cave page (bars-engine PR #313).
    "*": [
      "./tools/**",
      "./content/ontology-game/cave/pictures/**",
      "./content/ontology-game/**/*.glb",
      // The game sources themselves: build scripts copy what the browser needs into public/, and no route reads them at
      // run time. The J5 garment pipeline (bars-engine PR #364) pushed api/guidance to 250.22 MB without this line.
      "./content/ontology-game/**",
      "./public/ontology-game/**",
      // The Between's page and models (7 MB of .glb), loaded only by the browser. The first preview of bars-engine
      // PR #357 pushed api/guidance to 254.91 MB without this line.
      "./public/between/**",
      // Chapter 1's arrival aboard the ship and its models, loaded only by the browser.
      "./public/calrunia/**",
      // The Neko Animator bench (tools/neko-bench/build.mjs), a static site loaded only by the browser.
      "./public/vendor/neko-animation-bench-001/**",
      // Source art kept in git for the next round (the Between tea's .blend and its Blender build), never read at run
      // time. The first preview of the tea round 5 (bars-engine #463) pushed api/guidance to 250.91 MB without this line.
      "./art/**",
    ],
    "/api/321/ingest": ["./public/**/*", "./content/**/*", "./docs/**/*", "./.specify/**/*"],
  },
  // The board's MCP server reads the council skill it publishes (src/lib/mcp/skills.ts) by a computed path, which the
  // build cannot trace on its own. The sprite tools read the Heaven sect parts the same way (src/lib/wa/sprite-assembly.ts):
  // one composition stacks those sheets, so the catalog and the parts must travel with the function.
  outputFileTracingIncludes: {
    "/api/mcp": [
      "./.claude/skills/six-faces/**",
      "./public/wa/woka/sect-parts/**",
      "./public/wa/woka/layers/catalog.json",
      "./public/wa/woka/layers/catalog-sect.json",
    ],
    // The handover notes the owner reads at /board/handover are a repo doc (src/lib/board/handover.ts names the path
    // itself), so the build cannot trace it. Without this line the page works locally and answers "not in this deployment"
    // in production, which src/lib/board/__tests__/handover.test.ts refuses.
    "/board/handover": ["./docs/HANDOVER_FOUNDRY_AND_MCP_EVENTS.md"],
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "20mb",
    },
  },
  // Tap the Vein's embed is framed only by the Council Board on this same site (/board/council).
  async headers() {
    return [
      { source: "/tap-the-vein/embed", headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }] },
      // The Neko Animator bench runs as a /live/ game does: sandboxed in an opaque origin, so a model a visitor opens
      // in it cannot reach a player's cookies or the signed-in routes. Its own scripts, wasm and models then load as
      // cross-origin requests, hence the open CORS header. Same values as src/lib/live/store.ts LIVE_CSP.
      {
        source: "/vendor/neko-animation-bench-001/:path*",
        headers: [
          { key: "Content-Security-Policy", value: "sandbox allow-scripts allow-pointer-lock allow-popups allow-forms allow-modals allow-downloads" },
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "X-Content-Type-Options", value: "nosniff" },
        ],
      },
      // WorkAdventure's WokaImage loads sheets with crossOrigin="use-credentials".
      // `Access-Control-Allow-Origin: *` is rejected for credentialed image loads, which
      // made every sheet "invalid for this world" and bounced players back to the picker.
      // Reflect the world origin and allow credentials; keep Vary so caches do not mix origins.
      {
        source: "/wa/woka/:path*",
        headers: [
          { key: "Access-Control-Allow-Origin", value: "https://world.masteringallyship.com" },
          { key: "Access-Control-Allow-Credentials", value: "true" },
          { key: "Access-Control-Allow-Methods", value: "GET, HEAD, OPTIONS" },
          { key: "Vary", value: "Origin" },
        ],
      },
    ];
  },
  // Legacy /hand route renamed to /vault (see .specify/specs/hand-vault-rename).
  // 301-redirect old links/bookmarks, preserving sub-paths and query params.
  async redirects() {
    return [
      // The booking page was /podcasts until 2026-09-15; it now closes the podcast page.
      { source: "/podcasts", destination: "/podcast#on-your-show", permanent: true },
      // The standalone Vite game that served /game was retired (ember-economy-decompose T006);
      // /play is the current guided creative loop.
      { source: "/game", destination: "/play", permanent: false },
      { source: "/game/:path*", destination: "/play", permanent: false },
      // The Pixi lobby, its /world rooms and the profile room pages were retired for the Commons (council ticket
      // cmyda8tjo060s34gpu01d9bgh); an old link lands in the Commons. Temporary, so the Commons can move.
      { source: "/lobby", destination: "/board/creations/commons", permanent: false },
      { source: "/lobby/:path*", destination: "/board/creations/commons", permanent: false },
      { source: "/world", destination: "/board/creations/commons", permanent: false },
      { source: "/world/:path*", destination: "/board/creations/commons", permanent: false },
      { source: "/profile/:path*", destination: "/board/creations/commons", permanent: false },
      { source: "/hand", destination: "/vault", permanent: true },
      { source: "/hand/:path*", destination: "/vault/:path*", permanent: true },
      // wendell.masteringallyship.com is on this Vercel project and showed the home page. Its
      // front door is now the coaching map (position cg-subdomain, content/coaching-game/
      // 6FACE_PASS1_2026-10-09.md). Temporary, so the address can move if he flips it.
      {
        source: "/",
        has: [{ type: "host", value: "wendell.masteringallyship.com" }],
        destination: "https://masteringallyship.com/coaching",
        permanent: false,
      },
    ];
  },
  async rewrites() {
    return [
      // Ontology Alchemy Game (built by scripts/build-ontology-game.mjs). /ontology-game/wave
      // opens it with W.A.V.E. as the opening practice for the whole session.
      { source: '/ontology-game', destination: '/ontology-game/index.html' },
      { source: '/ontology-game/wave', destination: '/ontology-game/index.html' },
      // The body map's marks over time, on their own page.
      { source: '/ontology-game/body', destination: '/ontology-game/body.html' },
      // The Cave of Lessons: the block work walked inside the body map.
      { source: '/ontology-game/cave', destination: '/ontology-game/cave/index.html' },
      // Chapter 1's arrival aboard the ship (scripts/build-calrunia-arrive.mjs). The passport rides in the #p= fragment.
      // The living ship's trade deck (scripts/build-calrunia-deck.mjs); /calrunia/arrive?deck=trade opens it too.
      { source: '/calrunia/arrive', has: [{ type: 'query', key: 'deck', value: 'trade' }], destination: '/calrunia/deck/index.html' },
      { source: '/calrunia/arrive', destination: '/calrunia/arrive/index.html' },
      { source: '/calrunia/deck', destination: '/calrunia/deck/index.html' },
      // Environment Foundry Exp 001: the Bare Mountain Proving Grounds greybox, drawn from map.json.
      { source: '/foundry/bare-mountain', destination: '/foundry/bare-mountain/index.html' },
    ];
  },
};

export default nextConfig;
