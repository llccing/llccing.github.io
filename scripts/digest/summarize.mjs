/**
 * Turn fetched source items into digest prose via an OpenAI-compatible model.
 *
 * The model is never asked to produce a URL. It cites items by index and the
 * caller renders the real links from the fetched data, so a citation can only
 * point at something that was actually retrieved.
 *
 * Unlike the old post generator this throws on failure instead of degrading to
 * a template. A red CI job is more useful than a committed placeholder.
 */

import { DOMAIN_LABELS } from "./sources.mjs";

const MAX_COMPLETION_TOKENS = 8000;

function textFromContentParts(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";

  return content
    .map(part => {
      if (typeof part === "string") return part;
      if (!part || typeof part !== "object") return "";
      if (part.type && !["text", "output_text"].includes(part.type)) return "";
      return typeof part.text === "string" ? part.text : "";
    })
    .filter(Boolean)
    .join("\n");
}

/**
 * Accept the two text response contracts used by OpenAI-compatible gateways:
 * Chat Completions (`choices`) and Responses (`output_text` / `output`).
 */
export function extractResponseText(response) {
  if (typeof response === "string") {
    const raw = response.trim();
    if (!raw) return "";

    try {
      return extractResponseText(JSON.parse(raw));
    } catch {
      // Some gateways now return the model body as text/plain. Only accept a
      // body that looks like the requested digest Markdown, not an HTML error
      // page or a successful HTTP response containing an error sentence.
      return /^##\s+\S/m.test(raw) ? raw : "";
    }
  }

  if (!response || typeof response !== "object") return "";

  const chatChoice = response.choices?.[0];
  const chatText =
    textFromContentParts(chatChoice?.message?.content) ||
    (typeof chatChoice?.text === "string" ? chatChoice.text : "");
  if (chatText.trim()) return chatText;

  if (typeof response.output_text === "string" && response.output_text.trim()) {
    return response.output_text;
  }

  if (Array.isArray(response.output)) {
    const outputText = response.output
      .map(item => textFromContentParts(item?.content))
      .filter(Boolean)
      .join("\n");
    if (outputText.trim()) return outputText;
  }

  return textFromContentParts(response.content);
}

export function describeResponseShape(response) {
  if (response === null) return "null";
  if (typeof response !== "object") return typeof response;

  const keys = Object.keys(response).sort().slice(0, 20).join(",") || "none";
  const objectType =
    typeof response.object === "string" ? response.object : "unknown";
  const choices = Array.isArray(response.choices)
    ? response.choices.length
    : "absent";
  const output = Array.isArray(response.output) ? response.output.length : "absent";

  return `object=${objectType} keys=[${keys}] choices=${choices} output=${output}`;
}

/**
 * Some OpenAI-compatible proxies are configured as a bare host. The SDK appends
 * "/chat/completions" straight onto baseURL, which 404s without the /v1 prefix.
 */
export function normalizeBaseURL(raw) {
  try {
    const url = new URL(raw);
    if (url.pathname === "/" || url.pathname === "") url.pathname = "/v1";
    return url.toString().replace(/\/$/, "");
  } catch {
    return raw;
  }
}

function logApiError(err, label) {
  console.error(`AI request failed (${label}): ${err?.message}`);
  if (err?.status) console.error(`  status: ${err.status}`);
  const code = err?.code ?? err?.error?.code;
  if (code) console.error(`  code: ${code}`);
  if (err?.error) {
    try {
      console.error(`  body: ${JSON.stringify(err.error).slice(0, 500)}`);
    } catch {
      // non-serializable payload; the message above is enough
    }
  }
}

/**
 * Prompt text is duplicated in workers/digest-api/src/model.ts on purpose: the
 * Worker is the live path and this script is the rollback path, and each must
 * stay runnable on its own. Keep the two instruction blocks identical.
 */
function buildPrompt(itemsByDomain, dateStr) {
  const lines = [];
  let index = 0;
  const indexed = [];

  for (const [domain, items] of itemsByDomain) {
    lines.push(`\n## ${DOMAIN_LABELS[domain] ?? domain} (${domain})`);
    for (const item of items) {
      index += 1;
      indexed.push(item);
      lines.push(`[${index}] ${item.sourceLabel} — ${item.title}`);
      if (item.summary) lines.push(`    ${item.summary.slice(0, 600)}`);
    }
  }

  let prompt = `以下是 ${dateStr} 抓取到的技术动态原始条目，按领域分组：
${lines.join("\n")}

读者是十年经验的全栈工程师，日常写 Angular + Node BFF 与 Java/Spring Boot。读者画像只用来决定哪条进正文、哪条压进速览，不要用它推测某条对读者的影响。

请写一份中文简报，严格按下面的结构：

## 领域中文名

**值得读**
- **短主题（15 字内）** — 2-3 句：发生了什么、具体改了什么；材料自己给出了理由，才补一句它为什么重要。[n]

**更新**
- **短主题** — 1-2 句，只写具体变更：新增 API、废弃、默认值改变、破坏性改动、重要修复。[n]

**版本速览**：patch 版本、纯依赖升级、预发布版本写在同一个段落里，用「、」分隔，不使用列表，也不要写引用编号。

规则：
1. 一条一目。绝不把两条没有因果关系的事塞进同一个列表项，也不要在一句话里合并两个条目的引用编号。
2. 「值得读」每个领域最多 2 条：长文、深度分析、播客、有实质内容的大版本；没有就整档省略。
3. 「版本速览」是兜底，且必须写成一段话、不用「- 」列表：patch 版本、纯依赖更新、rc/beta 预发布、企业客户故事降级到这里；政策与安全声明只有在完全没有技术细节时才降级，有具体机制或数据的按「值得读」处理。速览里的每条都不写引用编号 [n]。
4. 只陈述材料明确写了的事实与机制。禁止「这意味着」「对开发者而言」「提升了体验」「值得关注」这类推断或评价；材料没写影响，就不写影响。
5. 小标题加粗，条目用「- 」列表，不要用表格，不要用三级标题；「## 」后必须原样照抄材料里给的中文领域名（包括其中的斜杠），不要改写成「与」或别的说法。
6. 引用统一写成 [n]，放在句子末尾，编号必须对应材料。
7. 不要输出 URL 或 Markdown 链接。
8. 不要写开场白、结语、日期，也不要写「本期共 N 条」。
9. 某档没有内容就省略该档；某领域没有值得写的条目，整个领域省略。
10. 只输出正文 Markdown，不要 frontmatter。`;

  // The `x` domain only ever reaches this path: the Worker fetches its own
  // sources and has no logged-in X session, so this addendum cannot drift from
  // the Worker prompt. It exists because tweet claims are unverified by nature.
  if (itemsByDomain.has("x")) {
    prompt += `

关于「X / 时间线」这个领域：这些条目来自 X 上的公开推文，作者是个人账号而非官方来源。只使用「值得读」和「更新」两档——推文没有版本号，不要写进「版本速览」。把信息最具体的 1-2 条写进「值得读」，其余按「更新」档一行一条说清它讲了什么；涉及价格、折扣、额度、封号的说法必须写成「某账号称」并保留材料里给出的数字，不要当已验证事实陈述，也不要只复述标题。`;
  }

  return { prompt, indexed };
}

/**
 * Turn index citations into real links. The model never emits a URL; every href
 * here comes from fetched metadata, so a citation cannot point anywhere the
 * reader was not actually sent. Anchor text is the source name rather than a
 * bare number, which is what makes the link usable while reading.
 */
export function linkifyBody(body, indexed) {
  return body.replace(/\[(\d{1,2})\]/g, (match, raw) => {
    const item = indexed[Number(raw) - 1];
    return item ? `[${item.sourceLabel}](${item.url})` : match;
  });
}

/** Render the citation list from real fetched data, never from model output. */
export function renderSources(indexed) {
  const lines = ["\n## 引用\n"];
  indexed.forEach((item, i) => {
    const date = item.publishedAt
      ? ` · ${new Date(item.publishedAt).toISOString().slice(0, 10)}`
      : "";
    lines.push(`${i + 1}. [${item.title}](${item.url}) — ${item.sourceLabel}${date}`);
  });
  return lines.join("\n") + "\n";
}

export async function summarize(itemsByDomain, dateStr) {
  const apiKey = process.env.AI_API_KEY;
  if (!apiKey) throw new Error("AI_API_KEY is not set");

  const baseURL = normalizeBaseURL(
    process.env.AI_BASE_URL || "https://api.openai.com/v1"
  );
  const model = process.env.AI_MODEL || "gpt-4o";

  const { default: OpenAI } = await import("openai");
  const openai = new OpenAI({ apiKey, baseURL });
  const { prompt, indexed } = buildPrompt(itemsByDomain, dateStr);

  console.log(`Summarizing ${indexed.length} items via ${model} @ ${baseURL}`);

  const messages = [
    {
      role: "system",
      content:
        "你是一个技术情报编辑，只根据给定材料写作，从不补充材料之外的事实，也不替材料下判断。",
    },
    { role: "user", content: prompt },
  ];

  // Reasoning models spend a large hidden budget before emitting content, and
  // they disagree on which parameters they accept: newer ones require
  // max_completion_tokens and reject a custom temperature, older ones only know
  // max_tokens. Try the modern shape first and step down on a rejected param.
  const attempts = [
    { label: "max_completion_tokens+temperature", max_completion_tokens: MAX_COMPLETION_TOKENS, temperature: 0.4 },
    { label: "max_completion_tokens", max_completion_tokens: MAX_COMPLETION_TOKENS },
    { label: "max_tokens", max_tokens: MAX_COMPLETION_TOKENS },
  ];

  let lastError = null;
  for (const { label, ...params } of attempts) {
    try {
      const response = await openai.chat.completions.create({ model, messages, ...params });
      const choice = response.choices?.[0];
      const content = extractResponseText(response);

      console.log(`Request succeeded using: ${label}`);
      console.log(`finish_reason: ${choice?.finish_reason ?? "n/a"}`);
      if (response.usage) console.log(`usage: ${JSON.stringify(response.usage)}`);

      if (!content?.trim()) {
        throw new Error(
          `model returned empty content (finish_reason=${choice?.finish_reason ?? "n/a"}; ${describeResponseShape(response)})`
        );
      }
      return { body: linkifyBody(content.trim(), indexed), indexed };
    } catch (err) {
      lastError = err;
      logApiError(err, label);
      // Only an explicit rejected-parameter response is worth retrying with a
      // different shape. A successful but unknown response contract will not
      // become compatible by sending the same request two more times.
      if (err?.status !== 400) break;
    }
  }

  throw lastError ?? new Error("all request attempts failed");
}
