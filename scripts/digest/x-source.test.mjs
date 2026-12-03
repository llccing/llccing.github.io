import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadXItems } from "./x-source.mjs";

const dirs = [];

function fixture(date, tweets, curated) {
  const dir = mkdtempSync(join(tmpdir(), "x-source-"));
  dirs.push(dir);
  writeFileSync(join(dir, `${date}.items.json`), JSON.stringify({ items: tweets }));
  if (curated) writeFileSync(join(dir, `${date}.curated.json`), JSON.stringify(curated));
  return dir;
}

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop(), { recursive: true, force: true });
});

const tweet = (overrides = {}) => ({
  id: "2128356051221442620",
  author: "certhon520",
  text: "在 SKILL.md 里写 !`gh pr diff`，技能加载前就执行 https://t.co/abc123",
  createdAt: "2026-12-03T05:10:00.000Z",
  likes: 4,
  bucket: "claude",
  isPromo: false,
  isRT: false,
  score: 3,
  ...overrides,
});

describe("x digest source", () => {
  it("maps a tweet to a digest item with a cleaned summary", () => {
    const dir = fixture("2026-12-03", [tweet()]);
    const { items } = loadXItems("2026-12-03", { dir });

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      domain: "x",
      sourceLabel: "@certhon520",
      url: "https://x.com/certhon520/status/2128356051221442620",
      publishedAt: "2026-12-03T05:10:00.000Z",
    });
    expect(items[0].summary).not.toContain("t.co");
  });

  it("drops promos, the hot bucket and content-free tweets", () => {
    const dir = fixture("2026-12-03", [
      tweet(),
      tweet({ id: "2", isPromo: true }),
      tweet({ id: "3", bucket: "hot" }),
      tweet({ id: "4", text: "wow" }),
    ]);

    expect(loadXItems("2026-12-03", { dir }).items).toHaveLength(1);
  });

  it("lets a curated pick supply its own url and note when the run no longer carries it", () => {
    const dir = fixture("2026-12-03", [], {
      picks: [
        {
          id: "2128360975019475091",
          handle: "dotey",
          url: "https://x.com/dotey/status/2128360975019475091",
          title: "八家 AI 公司与 NSA 同日呼吁后量子迁移",
          note: "八家公司联署声明，呼吁尽快迁移到后量子算法。",
        },
      ],
    });

    const { items } = loadXItems("2026-12-03", { dir });

    expect(items).toHaveLength(1);
    expect(items[0].sourceLabel).toBe("@dotey");
    expect(items[0].summary).toContain("后量子算法");
    // Derived from the snowflake, because the curated record has no timestamp.
    expect(items[0].publishedAt).toBe("2026-12-03T05:29:34.136Z");
  });

  it("prefers the curated note over marketing copy from the tweet", () => {
    const dir = fixture("2026-12-03", [tweet({ text: "限时 5 折，速戳链接" })], {
      picks: [{ id: "2128356051221442620", title: "技能预执行" }],
    });

    const { items } = loadXItems("2026-12-03", { dir });

    expect(items[0].title).toBe("技能预执行");
    expect(items[0].summary).toContain("原文：限时 5 折");
  });

  it("reports a missing run instead of throwing", () => {
    const dir = fixture("2026-12-03", []);
    expect(loadXItems("2026-12-04", { dir })).toEqual({
      items: [],
      source: expect.stringContaining("no x-digest run"),
    });
  });
});
