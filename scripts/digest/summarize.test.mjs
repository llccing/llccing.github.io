import { describe, expect, it } from "vitest";
import {
  describeResponseShape,
  extractResponseText,
  linkifyBody,
} from "./summarize.mjs";

describe("digest model response extraction", () => {
  it("extracts a standard Chat Completions message", () => {
    const response = {
      choices: [{ message: { content: "## AI\n标准响应" }, finish_reason: "stop" }],
    };

    expect(extractResponseText(response)).toBe("## AI\n标准响应");
  });

  it("joins multipart Chat Completions text", () => {
    const response = {
      choices: [
        {
          message: {
            content: [
              { type: "text", text: "第一段" },
              { type: "image_url", image_url: { url: "https://example.com" } },
              { type: "text", text: "第二段" },
            ],
          },
        },
      ],
    };

    expect(extractResponseText(response)).toBe("第一段\n第二段");
  });

  it("extracts the Responses API output_text shortcut", () => {
    expect(extractResponseText({ output_text: "## 全栈\nResponses 响应" })).toBe(
      "## 全栈\nResponses 响应"
    );
  });

  it("extracts nested Responses API output content", () => {
    const response = {
      object: "response",
      output: [
        { type: "reasoning", content: [] },
        {
          type: "message",
          content: [{ type: "output_text", text: "## AI\n嵌套响应" }],
        },
      ],
    };

    expect(extractResponseText(response)).toBe("## AI\n嵌套响应");
  });

  it("accepts raw Markdown returned as text/plain", () => {
    expect(extractResponseText("## AI\n原始 Markdown 响应")).toBe(
      "## AI\n原始 Markdown 响应"
    );
  });

  it("parses a JSON response returned as text/plain", () => {
    const response = JSON.stringify({
      choices: [{ message: { content: "## Web\nJSON 字符串响应" } }],
    });

    expect(extractResponseText(response)).toBe("## Web\nJSON 字符串响应");
  });

  it("rejects non-Markdown string envelopes", () => {
    expect(extractResponseText("<html>gateway error</html>")).toBe("");
    expect(extractResponseText("request accepted")).toBe("");
  });

  it("rejects unknown success envelopes and describes only their shape", () => {
    const response = { id: "secret-id", object: "job", status: "queued" };

    expect(extractResponseText(response)).toBe("");
    expect(describeResponseShape(response)).toBe(
      "object=job keys=[id,object,status] choices=absent output=absent"
    );
    expect(describeResponseShape(response)).not.toContain("secret-id");
  });
});

describe("digest citation linkification", () => {
  const indexed = [
    { sourceLabel: "Angular blog", url: "https://blog.angular.dev/a" },
    { sourceLabel: "Simon Willison", url: "https://simonwillison.net/b" },
  ];

  it("replaces a citation with a clickable source name", () => {
    expect(linkifyBody("改了什么。[2]", indexed)).toBe(
      "改了什么。[Simon Willison](https://simonwillison.net/b)"
    );
  });

  it("links every citation when one bullet cites two items", () => {
    expect(linkifyBody("两件事。[1][2]", indexed)).toBe(
      "两件事。[Angular blog](https://blog.angular.dev/a)[Simon Willison](https://simonwillison.net/b)"
    );
  });

  it("leaves an out-of-range citation untouched instead of inventing a link", () => {
    expect(linkifyBody("越界引用。[9]", indexed)).toBe("越界引用。[9]");
  });

  it("does not rewrite markdown links the model was told not to emit", () => {
    const body = "见 [文档](https://example.com/x) 一节。[1]";
    expect(linkifyBody(body, indexed)).toContain("[文档](https://example.com/x)");
  });
});
