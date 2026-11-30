import { availableParallelism, cpus } from "node:os";
import { matchedEntries } from "./match.js";
import { median } from "./rtf.js";
import type { AuditionRow } from "./run.js";
import type { AuditionSentence } from "./script.js";
import type { PronunciationEntry } from "../dictionary/index.js";

export interface MachineInfo {
  cpu: string;
  cores: number;
}

export function machineInfo(): MachineInfo {
  return { cpu: cpus()[0]?.model.trim() ?? "不明", cores: availableParallelism() };
}

const CSV_HEADER = [
  "engine",
  "speaker",
  "style",
  "style_id",
  "sentence_id",
  "dict",
  "chars",
  "audio_seconds",
  "synth_seconds",
  "rtf",
];

function csvCell(value: string | number): string {
  const text = typeof value !== "number" ? value : Number.isFinite(value) ? value.toFixed(3) : "";
  return /[",\r\n]/u.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** `results.csv`。先頭の `#` の行に、この PC の CPU の名前とコア数を書く。 */
export function renderCsv(rows: readonly AuditionRow[], machine: MachineInfo): string {
  const lines = [
    `# cpu: ${machine.cpu.replace(/[\r\n]+/gu, " ")}, cores: ${machine.cores}`,
    CSV_HEADER.join(","),
    ...rows.map((r) =>
      [
        r.engine,
        r.speakerName,
        r.styleName,
        String(r.styleId),
        r.sentenceId,
        r.dict === "on" ? "dict" : "nodict",
        String(r.chars),
        r.audioSeconds,
        r.synthSeconds,
        r.rtf,
      ]
        .map(csvCell)
        .join(","),
    ),
  ];
  return `${lines.join("\n")}\n`;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

interface VoiceKey {
  engine: string;
  speakerName: string;
  styleName: string;
  styleId: number;
}

const voiceId = (v: VoiceKey) => `${v.engine}:${v.styleId}`;
const voiceLabel = (v: VoiceKey) => `${v.engine} / ${v.speakerName} (${v.styleName}) #${v.styleId}`;
const rtfText = (value: number) => (Number.isFinite(value) ? value.toFixed(2) : "-");

/** 声ごと・辞書の有無ごとの RTF の中央値 (温めの 1 回は含まない)。 */
export function summarizeRtf(rows: readonly AuditionRow[]) {
  const groups = new Map<string, { voice: VoiceKey; on: number[]; off: number[] }>();
  for (const row of rows) {
    const key = voiceId(row);
    const group = groups.get(key) ?? { voice: row, on: [], off: [] };
    group[row.dict].push(row.rtf);
    groups.set(key, group);
  }
  return [...groups.values()].map((g) => ({
    voice: g.voice,
    off: g.off.length > 0 ? median(g.off) : Number.NaN,
    on: g.on.length > 0 ? median(g.on) : Number.NaN,
  }));
}

/** `index.html`。文ごとに声を並べ、辞書なし・ありを隣に置く。外部の資源は使わない。 */
export function renderHtml(options: {
  rows: readonly AuditionRow[];
  sentences: readonly AuditionSentence[];
  entries: readonly PronunciationEntry[];
  machine: MachineInfo;
  generatedAt: string;
}): string {
  const { rows, sentences, entries, machine } = options;
  const voices = [...new Map(rows.map((r) => [voiceId(r), r as VoiceKey])).values()];
  const cell = (voice: VoiceKey, sentenceId: string, dict: "on" | "off") => {
    const row = rows.find(
      (r) => voiceId(r) === voiceId(voice) && r.sentenceId === sentenceId && r.dict === dict,
    );
    if (row === undefined) return "<td>-</td>";
    return `<td><audio controls preload="none" src="${encodeURI(row.wavFile)}"></audio><br><small>RTF ${rtfText(row.rtf)} / ${row.audioSeconds.toFixed(1)} 秒</small></td>`;
  };
  const summaryRows = summarizeRtf(rows)
    .map(
      (s) =>
        `<tr><td>${escapeHtml(voiceLabel(s.voice))}</td><td>${rtfText(s.off)}</td><td>${rtfText(s.on)}</td></tr>`,
    )
    .join("\n");
  const sections = sentences
    .map((sentence) => {
      const hits = matchedEntries(sentence.text, entries);
      const hitText =
        hits.length === 0
          ? "なし"
          : hits.map((e) => `${escapeHtml(e.surface)} → ${escapeHtml(e.reading)}`).join("、");
      const body = voices
        .map(
          (voice) =>
            `<tr><th>${escapeHtml(voiceLabel(voice))}</th>${cell(voice, sentence.id, "off")}${cell(voice, sentence.id, "on")}</tr>`,
        )
        .join("\n");
      return `<section>
<h2>${escapeHtml(sentence.id)}</h2>
<p>${escapeHtml(sentence.text)}</p>
<p><small>効いた辞書の語: ${hitText}</small></p>
<table><thead><tr><th>声</th><th>辞書なし</th><th>辞書あり</th></tr></thead><tbody>
${body}
</tbody></table>
</section>`;
    })
    .join("\n");
  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>声の試聴</title>
<style>
body { font-family: sans-serif; margin: 16px auto; max-width: 960px; padding: 0 16px; }
table { border-collapse: collapse; width: 100%; margin-bottom: 24px; }
th, td { border: 1px solid #8884; padding: 6px 8px; text-align: left; vertical-align: top; }
audio { width: 220px; }
</style>
</head>
<body>
<h1>声の試聴</h1>
<p><small>${escapeHtml(options.generatedAt)} / CPU: ${escapeHtml(machine.cpu)} (${machine.cores} コア)</small></p>
<h2>速さ (RTF の中央値。小さいほど速い。温めの 1 回は除く)</h2>
<table><thead><tr><th>声</th><th>辞書なし</th><th>辞書あり</th></tr></thead><tbody>
${summaryRows}
</tbody></table>
${sections}
</body>
</html>
`;
}
