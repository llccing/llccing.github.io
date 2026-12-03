/**
 * X / timeline items for the digest's `x` domain.
 *
 * Why this is not a feed in SOURCES: reading a personal X timeline needs a
 * logged-in session cookie, and the Cloudflare Worker that fetches every other
 * source has none. The items come from the local bird CLI run in
 * `.workbuddy/x-digest/`, which only exists on the machine that owns the
 * cookies. So this loader is opt-in (`--x`) and CI never calls it.
 *
 * Input shape is the x-digest run output: `<date>.items.json` with one object
 * per surviving tweet. An optional `<date>.curated.json` narrows the set to a
 * hand-picked list and can override the one-line title; when it is present the
 * selection is taken from it verbatim, in its order.
 *
 * Nothing here publishes tweet text: the body is model-written from these
 * items, and the frontmatter keeps only title, permalink, handle and time.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = fileURLToPath(new URL("../../", import.meta.url));
const DEFAULT_DIR = join(REPO_ROOT, ".workbuddy", "x-digest", "out");

/** Buckets worth carrying into a technical digest. `hot` is deliberately out. */
const KEEP_BUCKETS = new Set(["claude", "deals", "indie", "frontend", "ai-tools"]);

/** Hard ceiling, so a busy timeline can never crowd out the feed domains. */
export const MAX_X_ITEMS = 8;

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, "utf-8"));
  } catch {
    return null;
  }
}

/** Collapse whitespace and drop t.co stubs, which carry no readable content. */
function cleanText(text) {
  return String(text ?? "")
    .replace(/https:\/\/t\.co\/\w+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function firstSentence(text, max = 60) {
  const match = text.match(/^[^。！？.!?]{1,200}[。！？.!?]?/);
  const candidate = (match ? match[0] : text).trim();
  return candidate.length > max ? `${candidate.slice(0, max)}…` : candidate;
}

/**
 * X ids are snowflakes: the top 42 bits are milliseconds since the X epoch, so
 * a curated pick that the pipeline no longer carries can still be dated exactly.
 * BigInt is required — these ids exceed Number.MAX_SAFE_INTEGER.
 */
function createdAtFromId(id) {
  try {
    const ms = Number(BigInt(String(id)) >> 22n) + 1_288_834_974_657;
    const date = new Date(ms);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  } catch {
    return null;
  }
}

function toDigestItem(tweet, override = {}) {
  const author = tweet.author ?? "unknown";
  const text = cleanText(tweet.text);
  const note = cleanText(override.note);
  const quoted = cleanText(tweet.quoted);
  const title = override.title?.trim() || firstSentence(text || note) || `@${author} 的推文`;

  // A curated note is the editor's distillation and carries the numbers the
  // tweet only implies, so it leads; the raw tweet follows as source text.
  const summaryParts = [];
  if (note) summaryParts.push(note);
  if (text && text !== note) summaryParts.push(`原文：${text}`);
  if (quoted) summaryParts.push(`引用原文：${quoted}`);

  return {
    domain: "x",
    sourceId: "x-timeline",
    sourceLabel: `@${author}`,
    title: title.slice(0, 120),
    url: tweet.url ?? `https://x.com/${author}/status/${tweet.id}`,
    summary: summaryParts.join(" ").slice(0, 600),
    publishedAt: tweet.createdAt ?? override.publishedAt ?? createdAtFromId(tweet.id),
    // Kept for the run log; not written to frontmatter.
    meta: { liking: tweet.likes ?? 0, bucket: tweet.bucket, promo: Boolean(tweet.isPromo) },
  };
}

/** `https://x.com/<handle>/status/<id>` -> `<handle>`. */
function handleFromUrl(url) {
  const match = String(url ?? "").match(/x\.com\/([^/]+)\/status\//);
  return match ? match[1] : "unknown";
}

/**
 * Load the X items for `date`.
 *
 * Returns `{ items, source }` where `source` explains where they came from, so
 * the caller can log something truthful when the count is zero.
 */
export function loadXItems(date, { dir = process.env.X_DIGEST_DIR || DEFAULT_DIR, max = MAX_X_ITEMS } = {}) {
  const itemsPath = join(dir, `${date}.items.json`);
  if (!existsSync(itemsPath)) {
    return { items: [], source: `no x-digest run found at ${itemsPath}` };
  }

  const payload = readJson(itemsPath);
  const tweets = Array.isArray(payload) ? payload : payload?.items;
  if (!Array.isArray(tweets)) {
    return { items: [], source: `${itemsPath} has no items array` };
  }
  const byId = new Map(tweets.map(tweet => [String(tweet.id), tweet]));

  const curated = readJson(join(dir, `${date}.curated.json`));
  const picks = Array.isArray(curated) ? curated : curated?.picks;

  if (Array.isArray(picks) && picks.length > 0) {
    const resolved = picks
      .map(pick => {
        const tweet = byId.get(String(pick.id));
        if (tweet) return toDigestItem(tweet, pick);
        // Editorially picked tweets are not always still in the run output:
        // the 24h window rolls, and re-running the pipeline can reclassify an
        // item out of the kept set. The curated file carries its own permalink
        // and note, so a pick never silently disappears.
        if (pick.url && pick.title) {
          return toDigestItem(
            {
              id: pick.id,
              author: pick.handle ?? handleFromUrl(pick.url),
              url: pick.url,
              text: pick.note ?? "",
              createdAt: pick.publishedAt,
            },
            pick
          );
        }
        return null;
      })
      .filter(Boolean)
      .slice(0, max);
    const unresolved = picks.length - resolved.length;
    return {
      items: resolved,
      source: `${date}.curated.json (${resolved.length}/${picks.length} picks)${unresolved ? `, ${unresolved} missing id and url` : ""}`,
    };
  }

  const auto = tweets
    .filter(tweet => !tweet.isPromo)
    .filter(tweet => KEEP_BUCKETS.has(tweet.bucket))
    .filter(tweet => cleanText(tweet.text).length >= 20)
    .filter(tweet => !(tweet.isRT && !tweet.likes))
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
    .slice(0, max)
    .map(tweet => toDigestItem(tweet));

  return { items: auto, source: `${date}.items.json (auto-picked by score)` };
}
