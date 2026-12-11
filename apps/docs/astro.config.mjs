import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";

// Cloudflare Pages serves the project at its root, so no `base` is needed.
// When a custom domain is attached, set SITE=https://<domain> in the docs workflow.
const site = process.env.SITE ?? "https://mcp-trigger-post-docs.pages.dev";
const base = process.env.BASE ?? "/";

const repo = "https://github.com/yusakman/mcp-trigger-post";

export default defineConfig({
  site,
  base,
  integrations: [
    starlight({
      title: "mcp-trigger-post",
      description:
        "Open-source (MIT) trigger engine + MCP server that watches social/web sources and reacts through the destinations you choose.",
      social: [{ icon: "github", label: "GitHub", href: repo }],
      editLink: { baseUrl: `${repo}/edit/main/apps/docs/` },
      sidebar: [
        {
          label: "Guides",
          items: ["getting-started", "configuration", "providers", "examples"],
        },
        { label: "MCP", items: ["mcp"] },
        {
          label: "Design docs",
          items: [
            { label: "Roadmap", link: `${repo}/blob/main/docs/ROADMAP.md` },
            { label: "Architecture", link: `${repo}/blob/main/docs/ARCHITECTURE.md` },
          ],
        },
        {
          label: "Project",
          items: [
            "sponsors",
            { label: "Contributing", link: `${repo}/blob/main/CONTRIBUTING.md` },
            { label: "Security", link: `${repo}/blob/main/SECURITY.md` },
          ],
        },
      ],
    }),
  ],
});
