import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const resolve = (relativePath: string): string =>
  fileURLToPath(new URL(relativePath, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@mcp-trigger-post/core": resolve("./packages/core/src/index.ts"),
      "@mcp-trigger-post/provider-kit": resolve("./packages/integrations/provider-kit/src/index.ts"),
      "@mcp-trigger-post/rss": resolve("./packages/integrations/rss/src/index.ts"),
      "@mcp-trigger-post/apify": resolve("./packages/integrations/apify/src/index.ts"),
      "@mcp-trigger-post/bundlesocial": resolve("./packages/integrations/bundlesocial/src/index.ts"),
      "@mcp-trigger-post/providers": resolve("./packages/integrations/providers/src/index.ts"),
    },
  },
  test: {
    include: ["packages/**/*.test.ts"],
    environment: "node",
    globals: false,
    passWithNoTests: true,
  },
});
