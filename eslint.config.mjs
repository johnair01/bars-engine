import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import reactPlugin from "eslint-plugin-react";
import reactHooksPlugin from "eslint-plugin-react-hooks";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    plugins: { react: reactPlugin, "react-hooks": reactHooksPlugin },
    rules: {
      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/no-unused-vars": "warn",
      "prefer-const": "warn",
      "@next/next/no-assign-module-variable": "warn",
      "react/no-unescaped-entities": "warn",
      "@next/next/no-html-link-for-pages": "warn",
      "react-hooks/rules-of-hooks": "warn",
      "react-hooks/set-state-in-effect": "warn",
      "@typescript-eslint/ban-ts-comment": "warn",
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Agent worktrees and generated files:
    ".claude/**",
    "vendor/**",
    "public/vendor/**",
    // Ajian Motion, vendored unchanged (MIT), with its bridge page; not project source:
    ".agents/skills/ajian-motion/**",
    "prisma/generated/**",
    // The MCP Apps client, vendored as one string by scripts/mcp/vendor-ext-apps.mjs.
    "src/lib/board/look-app/ext-apps-bundle.generated.ts",
    // Bundles that `npm run build` writes into public/ (gitignored; minified, not project source):
    "public/ontology-game/**",
    // Third-party libraries served as-is (three.js, three-mesh-bvh), not project source:
    "public/vendor/**",
    // The inkjs runtime copied beside the Lantern Walk notices (minified vendor file):
    "public/wa/lantern-walk/ink.js",
    // Vendor / third-party dirs:
    "LibreSprite/**",
    "backend/.venv/**",
    // Design handoff bundle — vendored reference material, not project source:
    "design/**",
    // Ontology Alchemy Game: browser-global React source carried over from its claude.ai
    // artifact, compiled by scripts/build-ontology-game.mjs, not part of the Next app:
    "content/ontology-game/**",
  ]),
]);

export default eslintConfig;
