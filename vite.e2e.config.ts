import { availableParallelism } from "node:os";

import { defineConfig } from "vite-plus";

export default defineConfig({
  test: {
    include: ["e2e/**/*.test.ts"],
    testTimeout: 120_000,
    hookTimeout: 120_000,
    // Every test runs Next.js, which uses several cores by itself. With five at a time,
    // tests time out on a CI runner with two cores.
    maxConcurrency: Math.min(5, Math.ceil(availableParallelism() / 2)),
  },
});
