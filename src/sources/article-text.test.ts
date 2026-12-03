import { describe, expect, it } from "vitest";
import { htmlToText, markdownToText } from "./article-text.js";

describe("htmlToText", () => {
  const html = `
<div class="post"><script>track()</script><style>.a{}</style>
<h2>見出し</h2>
<p>本文の<b>強調</b>と <a href="https://example.com/x">リンク</a> &amp; &#12354; &lt;T&gt;</p>
<figure><img src="a.png" alt="図"><figcaption>図の説明</figcaption></figure>
<svg><path d="M0"/></svg><iframe src="x"></iframe>
<ul><li>一つ目</li><li>二つ目</li></ul>
<pre><code class="language-ts"><span>const a = 1 &lt; 2;</span>
if (a) {
  run();
}</code></pre>
<p>おわり</p></div>`;

  it("文字だけを取り出し、画像・スクリプト・装飾を除く", () => {
    const text = htmlToText(html);
    expect(text).toContain("見出し");
    expect(text).toContain("本文の強調と リンク & あ <T>");
    expect(text).toContain("- 一つ目\n- 二つ目");
    expect(text).toContain("図の説明");
    expect(text).not.toMatch(/track|\.a\{|<img|<svg|<script|M0|iframe|a\.png/);
  });

  it("コードの塊は、改行と字下げを残す", () => {
    expect(htmlToText(html)).toContain("```\nconst a = 1 < 2;\nif (a) {\n  run();\n}\n```");
  });
});

describe("markdownToText", () => {
  const md = [
    "## はじめに",
    "",
    "![図](https://example.com/a.png)",
    "**強調**した [リンク](https://example.com) です。<br> <script>x()</script>",
    "",
    "```ts:a.ts",
    "const x = a < b; // # not heading",
    "```",
    "",
    "---",
    "おわり",
  ].join("\n");

  it("画像・リンクの URL・見出しや強調の記号・HTML の部品を除き、コードは残す", () => {
    const text = markdownToText(md);
    expect(text).toBe(
      [
        "はじめに",
        "",
        "強調した リンク です。",
        "",
        "```",
        "const x = a < b; // # not heading",
        "```",
        "",
        "おわり",
      ].join("\n"),
    );
  });
});
