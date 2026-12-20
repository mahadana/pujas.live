const path = require("path");

/** @type {import('next').NextConfig} */
module.exports = {
  // Next 16 writes an AGENTS.md (instructions for AI tools) into the project on
  // every `next dev`. We don't want generated files committed.
  agentRules: false,
  experimental: {
    agentUpgrade: false,
    // `next build` starts one worker per CPU to render pages, each costing
    // memory (a 9-CPU laptop was killed under a 700 MB limit). The droplet has
    // 2 GB of RAM in total, so keep the build small and predictable.
    cpus: 2,
  },
  // The site does not use next/image, and Caddy blocks /_next/image anyway.
  images: { unoptimized: true },
  // The repo root has its own package-lock.json (for ESLint); without this Next
  // guesses the wrong workspace root and warns in dev.
  outputFileTracingRoot: path.join(__dirname),
  poweredByHeader: false,
};
