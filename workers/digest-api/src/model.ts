import { DOMAIN_LABELS } from "./sources";
import type { DigestItem } from "./types";

const MODEL_TIMEOUT_MS = 150_000;

export class ModelError extends Error {
  constructor(readonly status: number | undefined, message: string) { super(message); }
}

function responseText(payload: any): string {
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content === "string") return content.trim();
  if (typeof payload?.output_text === "string") return payload.output_text.trim();
  return "";
}

/**
 * Canonical domain order for indexing. Citations are positional, so the list
 * handed to the model and the list used to resolve [n] must be built by the
 * same function — never re-derive one from the other.
 */
function orderedItems(items: DigestItem[]): DigestItem[] {
  const ordered: DigestItem[] = [];
  for (const domain of Object.keys(DOMAIN_LABELS)) {
    for (const item of items) if (item.domain === domain) ordered.push(item);
  }
  // Domains missing from the label map would otherwise vanish from the prompt
  // while still occupying an index; append them so numbering stays aligned.
  for (const item of items) if (!ordered.includes(item)) ordered.push(item);
  return ordered;
}

/**
 * Prompt text is duplicated in scripts/digest/summarize.mjs on purpose: the
 * Worker is the live path and the script is the rollback path, and each must
 * stay runnable on its own. Keep the two instruction blocks identical.
 */
function promptFor(ordered: DigestItem[], date: string): string {
  const lines: string[] = [];
  let index = 0;
  for (const domain of Object.keys(DOMAIN_LABELS)) {
    const domainItems = ordered.filter(item => item.domain === domain);
    if (!domainItems.length) continue;
    lines.push(`\n## ${DOMAIN_LABELS[domain]} (${domain})`);
    for (const item of domainItems) {
      index += 1;
      lines.push(`[${index}] ${item.sourceLabel} — ${item.title}`);
      if (item.summary) lines.push(`    ${item.summary.slice(0, 600)}`);
    }
  }
  return `以下是 ${date} 抓取到的技术动态原始条目，按领域分组：${lines.join("\n")}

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
}

/**
 * Turn index citations into real links. The model never emits a URL; every
 * href here comes from fetched metadata, so a citation cannot point anywhere
 * the reader was not actually sent. Anchor text is the source name rather than
 * a bare number, which is what makes the link usable while reading.
 */
export function linkify(body: string, ordered: DigestItem[]): string {
  return body.replace(/\[(\d{1,2})\]/g, (match, raw: string) => {
    const item = ordered[Number(raw) - 1];
    return item ? `[${item.sourceLabel}](${item.url})` : match;
  });
}

function validBody(body: string, itemCount: number): boolean {
  if (!body || !/^##\s+\S/m.test(body)) return false;
  const citations = [...body.matchAll(/\[(\d+)\]/g)].map(match => Number(match[1]));
  return citations.every(value => value >= 1 && value <= itemCount);
}

export async function summarize(items: DigestItem[], date: string, apiKey: string, baseUrl: string, model: string): Promise<string> {
  const ordered = orderedItems(items);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), MODEL_TIMEOUT_MS);
  try {
    const normalizedBaseUrl = baseUrl.replace(/\/$/, "").replace(/(?<!\/v1)$/, "/v1");
    const response = await fetch(`${normalizedBaseUrl}/chat/completions`, {
      method: "POST", signal: controller.signal,
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({ model, messages: [{ role: "system", content: "你是一个技术情报编辑，只根据给定材料写作，从不补充材料之外的事实，也不替材料下判断。" }, { role: "user", content: promptFor(ordered, date) }], max_completion_tokens: 8000, temperature: 0.4 }),
    });
    const raw = await response.text();
    let payload: any;
    try { payload = JSON.parse(raw); } catch { payload = null; }
    if (!response.ok) throw new ModelError(response.status, `HTTP ${response.status}`);
    const body = responseText(payload);
    if (!validBody(body, ordered.length)) throw new ModelError(undefined, "model returned invalid Markdown or citation");
    return linkify(body, ordered);
  } catch (error) {
    if (error instanceof ModelError) throw error;
    throw new ModelError(undefined, error instanceof Error ? error.message : String(error));
  } finally { clearTimeout(timeout); }
}
