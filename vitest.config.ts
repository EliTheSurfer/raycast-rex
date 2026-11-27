import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: process.env.REX_INTEGRATION ? ["tests/integration/**/*.test.ts"] : ["tests/*.test.ts"],
    testTimeout: process.env.REX_INTEGRATION ? 180_000 : 5_000,
    fileParallelism: !process.env.REX_INTEGRATION,
  },
});
