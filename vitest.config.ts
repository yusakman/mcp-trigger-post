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
      "@mcp-trigger-post/firecrawl": resolve("./packages/integrations/firecrawl/src/index.ts"),
      "@mcp-trigger-post/bundlesocial": resolve("./packages/integrations/bundlesocial/src/index.ts"),
      "@mcp-trigger-post/bluesky": resolve("./packages/integrations/bluesky/src/index.ts"),
      "@mcp-trigger-post/reddit": resolve("./packages/integrations/reddit/src/index.ts"),
      "@mcp-trigger-post/store-postgres": resolve(
        "./packages/integrations/store-postgres/src/index.ts",
      ),
      "@mcp-trigger-post/providers": resolve("./packages/integrations/providers/src/index.ts"),
    },
  },
  test: {
    include: ["packages/**/*.test.ts", "examples/**/*.test.ts"],
    environment: "node",
    globals: false,
    passWithNoTests: true,
  },
});
