import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Don't let `next dev` write its agent-instructions block to AGENTS.md (it is gitignored too).
  agentRules: false,
  // @autosketch/shared ships TypeScript source. Builds work without this today (pnpm's symlink
  // resolves it outside node_modules), but it keeps shared compiled if an install ever puts it
  // inside node_modules (e.g. injected or hoisted workspace deps).
  transpilePackages: ["@autosketch/shared"],
  // The drawing route reads public/data/<slug>.json, public/data/icons/<c>.json and
  // public/data/scenes/<c>.json with fs at run time. Public files are served by the CDN, not shipped
  // with functions, so include them in this route's function explicitly. The first glob doesn't reach
  // into the folders, hence their own entries.
  outputFileTracingIncludes: {
    "/api/v1/drawing": [
      "./public/data/*.json",
      "./public/data/icons/*.json",
      "./public/data/scenes/*.json",
    ],
  },
};

export default nextConfig;
