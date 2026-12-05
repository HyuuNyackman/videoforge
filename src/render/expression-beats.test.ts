import { describe, expect, it } from "vitest";
import {
  RACE,
  SHIELD_BEATS,
  keyArrivalFrame,
  keyholeTurn,
  raceBeat,
  raceCrossing,
  shieldBeat,
  windSway,
} from "./expression-beats.js";

// 題材の表現の、小さな出来事の動きの順を、時刻の表で確かめる。

describe("供給網: 鍵が回り、盾がブロックする", () => {
  const { hit, cycle, lungeFrom, lungeTo } = SHIELD_BEATS;
  const table = Array.from({ length: cycle }, (_, f) => ({ f, ...shieldBeat(f) }));

  it("悪い更新は近づき、当たる前に盾が飛び出し、当たった瞬間に弾けて、盾が戻る (この順)", () => {
    const peakLunge = table.reduce((b, row) => (row.lunge > b.lunge ? row : b));
    // 近づく: 当たる前は、時刻とともに進み続ける
    const approaching = table.filter((r) => r.f < hit);
    approaching.forEach((r, i) => {
      if (i > 0) expect(r.approach).toBeGreaterThanOrEqual(approaching[i - 1]!.approach);
    });
    expect(table[hit - 1]!.packet).toBe(true);
    expect(table[hit]!.packet).toBe(false);
    // 盾の飛び出しの頂点は、当たる時刻の近く (当たる前に動き出し、当たったあとに戻る)
    expect(table[hit + lungeFrom + 1]!.lunge).toBeGreaterThan(0);
    expect(table[hit + lungeFrom - 1]!.lunge).toBe(0);
    expect(peakLunge.f).toBeGreaterThanOrEqual(hit - 2);
    expect(peakLunge.f).toBeLessThanOrEqual(hit + 4);
    expect(table[hit + lungeTo + 1]!.lunge).toBe(0);
    // 弾けるのは、当たってから
    expect(table[hit - 1]!.burst).toBe(0);
    expect(table[hit + 5]!.burst).toBeGreaterThan(0);
    expect(table[hit + SHIELD_BEATS.burst]!.burst).toBe(1);
    // 飛び出しが戻りきる前に、弾けは始まっている (体当たりの勢いで弾ける)
    expect(table[hit + 2]!.lunge).toBeGreaterThan(0);
    expect(table[hit + 2]!.burst).toBeGreaterThan(0);
  });

  it("鍵は、着く順に鍵穴を回す。着く前は回らず、着いてから 1 回転する", () => {
    // 鍵 1 つ (位相 0) の場合。2 つめの鍵 (位相 0.5) は、別の時刻に着く
    const phases = [0];
    const start = 100;
    const count = 5;
    const arrivals = [0, 1, 2, 3, 4].map((node) => keyArrivalFrame(node, count, 0, start));
    // 位相 0 の鍵は、節点 1, 2, 3, 4, 0 の順に着く (最初に着くのは節点 1)
    expect(arrivals[1]!).toBeLessThan(arrivals[2]!);
    expect(arrivals[2]!).toBeLessThan(arrivals[3]!);
    expect(arrivals[3]!).toBeLessThan(arrivals[4]!);
    expect(arrivals[4]!).toBeLessThan(arrivals[0]!);
    const at = arrivals[2]!;
    expect(keyholeTurn(at - 1, 2, count, phases, start)).toBe(0);
    expect(keyholeTurn(at + 4, 2, count, phases, start)).toBeGreaterThan(0);
    expect(keyholeTurn(at + SHIELD_BEATS.turn, 2, count, phases, start)).toBeCloseTo(360, 5);
    // 一周して、次に着いたとき、また回る
    const lap = SHIELD_BEATS.keyLap * count;
    expect(keyholeTurn(at + lap + 4, 2, count, phases, start)).toBeGreaterThan(0);
    expect(keyholeTurn(at + lap + 4, 2, count, phases, start)).toBeLessThan(360);
  });
});

describe("速度: ロケットが時計を置いて、題の横を抜け、旗の前で止まる", () => {
  it("走る割合は増え続け、走り終わってから、つぶれて跳ねる", () => {
    let prev = -1;
    for (let t = 0; t <= RACE.run; t++) {
      const x = raceBeat(t).x;
      expect(x).toBeGreaterThanOrEqual(prev);
      prev = x;
    }
    expect(raceBeat(0).x).toBe(0);
    expect(raceBeat(RACE.run).x).toBe(1);
    expect(raceBeat(RACE.run - 1).squash).toBe(0);
    expect(raceBeat(RACE.run + 4).squash).toBeGreaterThan(0);
    expect(raceBeat(RACE.run + 9).hop).toBeGreaterThan(0.9);
    expect(raceBeat(RACE.run + RACE.settle).hop).toBe(0);
  });

  it("時計 (手前) を先に抜き、そのあとに題の横を抜ける。風で揺れるのは抜けたあと", () => {
    const clock = raceCrossing(0.3);
    const title = raceCrossing(0.6);
    expect(clock).toBeLessThan(title);
    expect(title).toBeLessThanOrEqual(RACE.run);
    expect(windSway(title - 1, title)).toBe(0);
    expect(Math.abs(windSway(title + 2, title))).toBeGreaterThan(0);
    expect(Math.abs(windSway(title + 40, title))).toBeLessThan(0.5);
    expect(windSway(title + 99, title)).toBe(0);
  });
});
