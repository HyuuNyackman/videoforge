// つかみの題材の表現の、小さな出来事の時刻 (フレーム)。描画と、動きの順の検査が、同じ計算を使う。純粋な関数。
// 線を流れる粒・走る光・弾けるかけらは、背景と同じく主役の動きに数えない。

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const prog = (frame: number, a: number, b: number): number => clamp01((frame - a) / (b - a));
const easeOut = (t: number): number => 1 - (1 - t) ** 3;

// ---- 供給網: 鍵が回り、悪い更新を盾がブロックする ----

export const SHIELD_BEATS = {
  /** 鍵が 1 つの節点から次の節点へ渡るフレーム数 */
  keyLap: 24,
  /** 悪い更新が来る周期と、盾に当たるまでのフレーム数 */
  cycle: 84,
  hit: 34,
  /** 鍵が着いてから、鍵穴が回り終わるまで */
  turn: 16,
  /** 悪い更新が当たる前に、盾が飛び出し始める早さと、戻り終わるまで */
  lungeFrom: -8,
  lungeTo: 12,
  /** 小さく弾けるかけらが飛ぶフレーム数 */
  burst: 22,
} as const;

export interface ShieldBeat {
  /** 悪い更新が進んだ割合 (0〜1。当たったら 1 のまま消える) */
  approach: number;
  /** 悪い更新が見えているか */
  packet: boolean;
  /** 盾の体当たり (0 → 1 → 0)。当たる直前から当たったあとにかけて */
  lunge: number;
  /** 弾けるかけらの進み (0〜1。当たる前は 0) */
  burst: number;
}

/** 周期の中の時刻 `local` (0 〜 cycle) での、悪い更新と盾の様子 */
export function shieldBeat(local: number): ShieldBeat {
  const { hit, lungeFrom, lungeTo, burst } = SHIELD_BEATS;
  const lungeK = prog(local, hit + lungeFrom, hit + lungeTo);
  return {
    approach: local < hit ? easeOut(local / hit) : 1,
    packet: local < hit,
    lunge: lungeK === 0 || lungeK === 1 ? 0 : Math.sin(Math.PI * lungeK),
    burst: prog(local, hit, hit + burst),
  };
}

/** 鍵 (位相 `phase`) が節点 `node` に着くフレーム (最初の周回で、`start` から数える) */
export function keyArrivalFrame(node: number, count: number, phase: number, start: number): number {
  const { keyLap } = SHIELD_BEATS;
  // 鍵の位置 u = t / keyLap + phase。u が節点の番号 (整数) に着いたとき、その節点に着く
  let m = Math.ceil(phase + 1e-9);
  while (m % count !== node % count) m++;
  return start + (m - phase) * keyLap;
}

/** 節点 `node` の鍵穴が回る角度 (度)。鍵が着いてから `turn` フレームで 1 回転 */
export function keyholeTurn(
  frame: number,
  node: number,
  count: number,
  phases: readonly number[],
  start: number,
): number {
  const { keyLap, turn } = SHIELD_BEATS;
  let best = -1;
  for (const phase of phases) {
    // いちばん新しい着いた時刻
    const first = keyArrivalFrame(node, count, phase, start);
    if (frame < first) continue;
    const period = keyLap * count;
    const last = first + Math.floor((frame - first) / period) * period;
    best = Math.max(best, last);
  }
  return best < 0 ? 0 : 360 * easeOut(prog(frame, best, best + turn));
}

// ---- 速度: ロケットが時計を置いていき、題の横を抜け、旗の前でぴたっと止まる ----

export const RACE = {
  /** 走る長さ (フレーム) */
  run: 34,
  /** 止まって跳ねる長さ */
  settle: 18,
} as const;

export interface RaceBeat {
  /** 走った割合 (0〜1)。0 は出発前、1 は旗の前 */
  x: number;
  /** 止まったあとの跳ね (0〜1) */
  hop: number;
  /** 止まる瞬間のつぶれ (0 → 1 → 0) */
  squash: number;
}

/** 出発から `t` フレーム後のロケット。加速して走り、最後にぴたっと止まる */
export function raceBeat(t: number): RaceBeat {
  const u = prog(t, 0, RACE.run);
  const stopAt = RACE.run;
  const after = prog(t, stopAt, stopAt + RACE.settle);
  return {
    x: u ** 1.7,
    hop: after === 0 || after === 1 ? 0 : Math.sin(Math.PI * after),
    squash:
      after === 0 || after === 1 ? 0 : Math.sin(Math.PI * Math.min(1, after * 2)) * (1 - after),
  };
}

/** ロケットの走った割合が `at` (0〜1) を越えるフレーム (出発からの数) */
export function raceCrossing(at: number): number {
  for (let t = 0; t <= RACE.run; t++) if (raceBeat(t).x >= at) return t;
  return RACE.run;
}

/** 題の言葉が風で揺れる量 (px)。ロケットが題の横を抜けた時刻 `passAt` から、減りながら揺れる */
export function windSway(frame: number, passAt: number): number {
  const t = frame - passAt;
  if (t < 0 || t > 40) return 0;
  return 14 * Math.sin(t * 0.7) * Math.exp(-t / 10);
}
