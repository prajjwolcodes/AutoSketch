import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // @autosketch/shared ships TypeScript source. Builds work without this today (pnpm's symlink
  // resolves it outside node_modules), but it keeps shared compiled if an install ever puts it
  // inside node_modules (e.g. injected or hoisted workspace deps).
  transpilePackages: ["@autosketch/shared"],
};

export default nextConfig;
