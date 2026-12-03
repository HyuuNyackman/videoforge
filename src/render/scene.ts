import { z } from "zod";

// Shorts の「場面の型」。語りの文ごとに 1 つ、型とそのデータを台本が決め、描画が型の部品で描く。
// データの個数と字数には上限があり、縦の画面 (1080×1920) の図の領域に収まる。
// 台本 (`core/script-schema.ts`) もこの形を使う。

/** 図に出すラベルの字数の上限 */
export const LABEL_MAX = 10;
/** 流れに添えるラベルの字数の上限 */
export const FLOW_LABEL_MAX = 8;
export const QUESTION_MAX = 40;
export const TITLE_MAX = 16;
export const POINT_MAX = 40;

export const HOOK_REMOVED_MAX = 3;
export const HOOK_LIT_MAX = 6;
export const NETWORK_NODES_MIN = 2;
export const NETWORK_NODES_MAX = 7;
export const NETWORK_FLOWS_MAX = 6;
export const NETWORK_GROUP_MAX = 3;
export const COUNTER_CHIPS_MAX = 5;
export const POINTS_MIN = 2;
export const POINTS_MAX = 5;

/** 流れの色の種類。データ・モデル (重み)・結果・注意 */
export const FLOW_KINDS = ["data", "model", "result", "alert"] as const;
export type FlowKind = (typeof FLOW_KINDS)[number];

const Label = z.string().min(1).max(LABEL_MAX);
const Icon = z.string().min(1).max(24);

/** アイコン名とラベル */
export const SceneItem = z.object({ icon: Icon, label: Label });
export type SceneItem = z.infer<typeof SceneItem>;

/** 節点。0 番目が中央、あとは周り。`group` が同じ節点は同じ色になる */
export const SceneNode = z.object({
  icon: Icon,
  label: Label,
  group: z.number().int().min(0).max(NETWORK_GROUP_MAX).optional(),
});
export type SceneNode = z.infer<typeof SceneNode>;

/** 流れ。`from`・`to` は節点の番号 */
export const SceneFlow = z.object({
  from: z
    .number()
    .int()
    .min(0)
    .max(NETWORK_NODES_MAX - 1),
  to: z
    .number()
    .int()
    .min(0)
    .max(NETWORK_NODES_MAX - 1),
  label: z.string().max(FLOW_LABEL_MAX).optional(),
  kind: z.enum(FLOW_KINDS).optional(),
});
export type SceneFlow = z.infer<typeof SceneFlow>;

/** つかみ: 古いものに × が付き、新しいものが次々に灯る */
export const HookScene = z.object({
  component: z.literal("hook"),
  removed: z.array(SceneItem).max(HOOK_REMOVED_MAX),
  lit: z.array(SceneItem).min(1).max(HOOK_LIT_MAX),
  /** 新しいものが灯ったあとに、グリッチで現れる題 (製品や技術の名前) */
  title: z.string().min(1).max(TITLE_MAX).optional(),
});

/** つながりと通信: 中央と周りの節点を線で結び、光の粒が流れる。`reject` は弾く、`merge` は合わせる */
export const NetworkScene = z.object({
  component: z.literal("network"),
  nodes: z.array(SceneNode).min(NETWORK_NODES_MIN).max(NETWORK_NODES_MAX),
  flows: z.array(SceneFlow).max(NETWORK_FLOWS_MAX),
  reject: z.boolean().optional(),
  merge: z.boolean().optional(),
});

/** 数字: 数え上がり、下に文字のチップ */
export const CounterScene = z.object({
  component: z.literal("counter"),
  value: z.number().finite(),
  unit: z.string().max(LABEL_MAX),
  chips: z.array(Label).max(COUNTER_CHIPS_MAX),
});

/** 締め: 全体を引きで、問いの一文 */
export const OutroScene = z.object({
  component: z.literal("outro"),
  question: z.string().min(1).max(QUESTION_MAX),
});

/** 予備: 要点 (今の箇条書きの見せ方) */
export const PointsScene = z.object({
  component: z.literal("points"),
  items: z.array(z.string().min(1).max(POINT_MAX)).min(POINTS_MIN).max(POINTS_MAX),
});

/** 描画の入力に入る、場面の部品。要点は、今の箇条書き (`bullets`) で描く */
export const RenderSceneVisuals = [HookScene, NetworkScene, CounterScene, OutroScene] as const;

export const SCENE_TYPES = ["hook", "network", "counter", "outro", "points"] as const;
export type SceneType = (typeof SCENE_TYPES)[number];

/** テロップの文字数の上限 (改行・空白を含む)。字数の上限 (設定) より十分に大きい、形だけの上限 */
export const CAPTION_SHAPE_MAX = 60;

/**
 * 場面に付く、文の情報。`lineId` は Shorts のセリフの id。
 * `caption` は画面に出すテロップ (語りの要点を縮めた 1〜2 行)、`highlights` はその中の光らせる語。
 */
const OfLine = {
  lineId: z.string().min(1).max(40),
  caption: z.string().min(1).max(CAPTION_SHAPE_MAX).optional(),
  highlights: z.array(z.string().min(1).max(CAPTION_SHAPE_MAX)).max(2).optional(),
};

/** 台本が文ごとに持つ場面 */
export const Scene = z.discriminatedUnion("component", [
  HookScene.extend(OfLine),
  NetworkScene.extend(OfLine),
  CounterScene.extend(OfLine),
  OutroScene.extend(OfLine),
  PointsScene.extend(OfLine),
]);
export type Scene = z.infer<typeof Scene>;

/** 場面の部品の `component` の値 (描画の入力の側) */
export const SCENE_COMPONENTS: readonly string[] = ["hook", "network", "counter", "outro"];

/** 場面を、描画の入力の部品にする。要点は、今の箇条書き (`bullets`) */
export function sceneToVisual(
  scene: Scene,
):
  | z.infer<typeof HookScene>
  | z.infer<typeof NetworkScene>
  | z.infer<typeof CounterScene>
  | z.infer<typeof OutroScene>
  | { component: "bullets"; items: string[] } {
  switch (scene.component) {
    case "hook":
      return {
        component: "hook",
        removed: scene.removed,
        lit: scene.lit,
        ...(scene.title === undefined ? {} : { title: scene.title }),
      };
    case "network":
      return {
        component: "network",
        nodes: scene.nodes,
        flows: scene.flows,
        ...(scene.reject === undefined ? {} : { reject: scene.reject }),
        ...(scene.merge === undefined ? {} : { merge: scene.merge }),
      };
    case "counter":
      return { component: "counter", value: scene.value, unit: scene.unit, chips: scene.chips };
    case "outro":
      return { component: "outro", question: scene.question };
    case "points":
      return { component: "bullets", items: scene.items };
  }
}

/** 1 文のセリフから、要点 (2〜5 個) を作る。場面が使えないときの予備 */
export function pointsFromText(text: string, heading?: string): string[] {
  const clip = (value: string) => [...value.trim()].slice(0, POINT_MAX).join("");
  const pieces = text
    .split(/[、。！？]/)
    .map(clip)
    .filter((piece) => piece !== "");
  const items = pieces.length >= POINTS_MIN ? pieces : [clip(text)];
  if (items.length < POINTS_MIN) items.unshift(clip(heading ?? "") || "要点");
  return items.slice(0, POINTS_MAX);
}
