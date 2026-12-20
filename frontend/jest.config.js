// next/jest compiles with SWC, like `next build`, so no Babel config is needed.
const nextJest = require("next/jest");

const createJestConfig = nextJest({ dir: __dirname });

module.exports = createJestConfig({
  moduleNameMapper: {
    "^@/components/(.*)$": "<rootDir>/components/$1",
    "^@/lib/(.*)$": "<rootDir>/lib/$1",
    "^@/pages/(.*)$": "<rootDir>/pages/$1",
  },
  // jest 26 (before this upgrade) defaulted to jsdom.
  testEnvironment: "jsdom",
  testPathIgnorePatterns: ["/pages/", "/node_modules/"],
  verbose: true,
});
