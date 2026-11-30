/** WAV (RIFF) のヘッダーから、音声の長さ (ミリ秒) を読む。PCM を前提にする。 */
export function wavDurationMs(buf: Uint8Array): number {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const tag = (at: number) => String.fromCharCode(...buf.subarray(at, at + 4));
  if (buf.byteLength < 12 || tag(0) !== "RIFF" || tag(8) !== "WAVE") {
    throw new Error("WAV として読めません");
  }
  let byteRate: number | undefined;
  let offset = 12;
  while (offset + 8 <= buf.byteLength) {
    const id = tag(offset);
    const size = view.getUint32(offset + 4, true);
    const body = offset + 8;
    if (id === "fmt ") {
      byteRate = view.getUint32(body + 8, true);
    } else if (id === "data") {
      if (byteRate === undefined || byteRate === 0) throw new Error("fmt チャンクがありません");
      // 書き出し中のファイルは size が実際より大きいことがあるので、実際の残りで切る
      const bytes = Math.min(size, buf.byteLength - body);
      return Math.round((bytes / byteRate) * 1000);
    }
    offset = body + size + (size % 2);
  }
  throw new Error("data チャンクがありません");
}

/** 無音の PCM (16 bit・モノラル) の WAV を作る。VOICEVOX を使わない計測で使う。 */
export function silentWav(durationMs: number, sampleRate = 24000): Uint8Array {
  const samples = Math.round((durationMs / 1000) * sampleRate);
  const dataBytes = samples * 2;
  const out = new Uint8Array(44 + dataBytes);
  const view = new DataView(out.buffer);
  const put = (at: number, text: string) => {
    for (let i = 0; i < text.length; i++) out[at + i] = text.charCodeAt(i);
  };
  put(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  put(8, "WAVE");
  put(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // モノラル
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  put(36, "data");
  view.setUint32(40, dataBytes, true);
  return out;
}
