import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadRenderInput } from "./input.js";
import { renderCommand } from "./render.js";

const input = {
  schemaVersion: 1,
  theme: "dark",
  topic: { kind: "news", title: "t", facts: [] },
  landscape: {
    durationMs: 1000,
    segments: [
      {
        id: "s1",
        startMs: 0,
        durationMs: 1000,
        lines: [{ id: "l1", text: "あ", startMs: 0, durationMs: 1000 }],
      },
    ],
  },
};

async function dir(withAudio: boolean, json: unknown = input) {
  const d = await mkdtemp(join(tmpdir(), "vf-render-"));
  await writeFile(join(d, "render-input.json"), JSON.stringify(json));
  if (withAudio) {
    await mkdir(join(d, "audio"));
    await writeFile(join(d, "audio", "l1.wav"), "");
  }
  return d;
}

describe("loadRenderInput", () => {
  it("音声がそろっていれば読める", async () => {
    expect((await loadRenderInput(await dir(true))).theme).toBe("dark");
  });

  it("音声が足りないとエラー", async () => {
    await expect(loadRenderInput(await dir(false))).rejects.toThrow("audio/l1.wav");
  });

  it("スキーマに合わないとエラー", async () => {
    await expect(loadRenderInput(await dir(true, { ...input, theme: 1 }))).rejects.toThrow("theme");
  });

  it("render-input.json がないとエラー", async () => {
    await expect(loadRenderInput(await mkdtemp(join(tmpdir(), "vf-render-")))).rejects.toThrow();
  });
});

describe("renderCommand", () => {
  it("検査した入力と出力のパスを描画に渡す", async () => {
    const d = await dir(true);
    const calls: string[] = [];
    await renderCommand({ inputDir: d, outDir: "out", log: () => {} }, async (a) => {
      calls.push(a.outDir, a.input.theme);
    });
    expect(calls).toEqual(["out", "dark"]);
  });

  it("仮の実装は未実装のエラーを投げる", async () => {
    await expect(
      renderCommand({ inputDir: await dir(true), outDir: "o", log: () => {} }),
    ).rejects.toThrow("まだ実装");
  });
});

describe("BGM の切り替え (設定)", () => {
  const settings = { enabled: true, files: ["calm.mp3"] };

  async function withBgm(file: boolean) {
    const d = await dir(true);
    if (file) {
      await mkdir(join(d, "bgm"));
      await writeFile(join(d, "bgm", "calm.mp3"), "");
    }
    return d;
  }

  it("設定を渡さなければ、BGM は無し", async () => {
    expect((await loadRenderInput(await dir(true))).bgm).toBeUndefined();
  });

  it("設定が有効なら、その曲を重ねる", async () => {
    const input = await loadRenderInput(await withBgm(true), settings);
    expect(input.bgm?.file).toBe("calm.mp3");
  });

  it("設定が有効でファイルがなければエラー", async () => {
    await expect(loadRenderInput(await withBgm(false), settings)).rejects.toThrow("bgm/calm.mp3");
  });

  it("設定が無効なら、入力に BGM があっても使わない", async () => {
    const d = await dir(true, { ...input, bgm: { file: "calm.mp3", volume: 0.2 } });
    const loaded = await loadRenderInput(d, { enabled: false, files: [] });
    expect(loaded.bgm).toBeUndefined();
  });
});

describe("効果音の切り替え (設定)", () => {
  const on = { enabled: true, volume: 0.25, duck: 0.5 };

  it("設定を渡さなければ、入力のとおり", async () => {
    expect((await loadRenderInput(await dir(true))).sfx).toBeUndefined();
    const d = await dir(true, { ...input, sfx: { volume: 0.3, duck: 0.4 } });
    expect((await loadRenderInput(d)).sfx).toEqual({ volume: 0.3, duck: 0.4 });
  });

  it("設定が有効なら、その音量にする", async () => {
    const loaded = await loadRenderInput(await dir(true), undefined, on);
    expect(loaded.sfx).toEqual({ volume: 0.25, duck: 0.5 });
  });

  it("設定が無効なら、入力に書いてあっても使わない", async () => {
    const d = await dir(true, { ...input, sfx: { volume: 0.3, duck: 0.4 } });
    const loaded = await loadRenderInput(d, undefined, { ...on, enabled: false });
    expect(loaded.sfx).toBeUndefined();
  });
});
