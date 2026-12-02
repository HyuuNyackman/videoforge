import { describe, expect, it } from "vitest";
import { codeText, decodeEntities, plainText, sanitizeRenderInput } from "./text.js";
import type { RenderInput } from "./schema.js";

describe("plainText", () => {
  it("HTML の文字参照を文字に戻す (二重に escape されたものも)", () => {
    expect(plainText("https:&#x2F;&#x2F;example.com&#x2F;a?b=1&amp;c=2")).toBe(
      "https://example.com/a?b=1&c=2",
    );
    expect(decodeEntities("&amp;#x2F;")).toBe("/");
  });

  it("タグとコメントを取り除き、空白を 1 つにする", () => {
    expect(plainText('<p>速い</p>\n<a href="x">リンク</a> <!-- 注 -->です')).toBe(
      "速い リンク です",
    );
  });

  it("不等号の比較は消さない", () => {
    expect(plainText("a < b かつ b > c")).toBe("a < b かつ b > c");
  });
});

describe("codeText", () => {
  it("全体を包む ``` の囲みを外す", () => {
    expect(codeText("```ts\nconst a = 1;\n```")).toBe("const a = 1;");
  });

  it("<pre><code> の囲みと文字参照を外す", () => {
    expect(codeText('<pre><code class="x">if (a &lt; b) {}\n</code></pre>')).toBe("if (a < b) {}");
  });

  it("JSON の文字列や { code } で包まれていたら、中のコードを取り出す", () => {
    expect(codeText('"const a = 1;\\nconst b = 2;"')).toBe("const a = 1;\nconst b = 2;");
    expect(codeText('{"code":"run()","language":"ts"}')).toBe("run()");
  });

  it("改行が \\n の 2 文字のままなら改行にする", () => {
    expect(codeText("a();\\nb();")).toBe("a();\nb();");
  });

  it("コードの中身のタグ (HTML のコード) は消さない", () => {
    expect(codeText('<div class="a">hi</div>')).toBe('<div class="a">hi</div>');
  });

  it("囲みも文字参照もない普通のコードは、そのまま", () => {
    expect(codeText("const a = { b: 1 };")).toBe("const a = { b: 1 };");
  });
});

describe("sanitizeRenderInput", () => {
  const line = { id: "l1", text: "&lt;b&gt;速い&lt;/b&gt;です", startMs: 0, durationMs: 1000 };
  const input: RenderInput = {
    schemaVersion: 1,
    theme: "dark",
    topic: {
      kind: "news",
      title: "題",
      description: "https:&#x2F;&#x2F;a.example&#x2F;x",
      facts: [],
    },
    landscape: {
      durationMs: 1000,
      segments: [
        {
          id: "s1",
          heading: "<b>見出し</b>",
          visual: { component: "code", language: "ts", code: "```ts\nrun();\n```" },
          startMs: 0,
          durationMs: 1000,
          lines: [line],
        },
      ],
    },
  };

  it("画面に出す文字から、マークアップを取り除く", () => {
    const out = sanitizeRenderInput(input);
    expect(out.topic.description).toBe("https://a.example/x");
    const segment = out.landscape.segments[0]!;
    expect(segment.heading).toBe("見出し");
    expect(segment.visual).toEqual({ component: "code", language: "ts", code: "run();" });
    expect(segment.lines[0]?.text).toBe("速いです");
  });

  it("元の入力は変えない", () => {
    sanitizeRenderInput(input);
    expect(input.topic.description).toContain("&#x2F;");
  });
});
