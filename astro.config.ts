import { defineConfig, passthroughImageService } from "astro/config";
import tailwind from "@astrojs/tailwind";
import react from "@astrojs/react";
import remarkToc from "remark-toc";
import remarkCollapse from "remark-collapse";
import sitemap from "@astrojs/sitemap";
import { remarkReadingTime } from "./src/utils/remark-reading-time";
import { rehypeCommentAnchors } from "./src/utils/rehype-comment-anchors";
import { DIGEST_DOMAINS, SITE } from "./src/config";

// Set timezone to Asia/Shanghai (UTC+8) for all date processing
process.env.TZ = "Asia/Shanghai";

// https://astro.build/config
export default defineConfig({
  site: SITE.website,
  redirects: {
    // 领域时间线已独立成一级栏目：/digest/domain/<x>/ -> /domain/<x>/。
    // 静态输出下这些条目会生成 meta-refresh 页面，旧链接（含分享出去的）不会断。
    "/digest/domain": "/domain/",
    ...Object.fromEntries(
      DIGEST_DOMAINS.map(domain => [
        `/digest/domain/${domain}`,
        `/domain/${domain}/`,
      ])
    ),
  },
  integrations: [
    tailwind({
      applyBaseStyles: false,
    }),
    react(),
    // 简历页是未公开的草稿，不进 sitemap；迁移用的跳转页也不该被收录
    sitemap({
      filter: page =>
        !page.includes("/portfolio/") && !page.includes("/digest/domain/"),
    }),
  ],
  markdown: {
    rehypePlugins: [rehypeCommentAnchors],
    remarkPlugins: [
      remarkReadingTime,
      remarkToc,
      [
        remarkCollapse,
        {
          test: "Table of contents",
        },
      ],
    ],
    shikiConfig: {
      theme: "one-dark-pro",
      wrap: true,
    },
  },
  vite: {
    optimizeDeps: {
      exclude: ["@resvg/resvg-js"],
    },
  },
  scopedStyleStrategy: "where",
  image: {
    service: passthroughImageService(),
  },
});
