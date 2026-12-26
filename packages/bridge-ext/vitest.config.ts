import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    setupFiles: ["tests/dom-fixture.ts"],
    include: ["tests/**/*.test.ts"],
  },
});
