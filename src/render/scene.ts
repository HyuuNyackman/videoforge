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

export const HOOK_REMOVED_MAX = 2;
export const HOOK_LIT_MAX = 4;
export const NETWORK_NODES_MIN = 2;
export const NETWORK_NODES_MAX = 6;
export const NETWORK_FLOWS_MAX = 4;
export const NETWORK_GROUP_MAX = 3;
export const COUNTER_CHIPS_MAX = 3;
export const POINTS_MIN = 2;
export const POINTS_MAX = 5;

/** 比べる場面: 項目の行数の上限と、項目名・値の字数の上限 */
export const VERSUS_ROWS_MIN = 2;
export const VERSUS_ROWS_MAX = 4;
export const VERSUS_ROW_LABEL_MAX = 8;
export const VERSUS_CELL_MAX = 10;
/** 手順の場面: 段の数の上限 */
export const PROCEDURE_STAGES_MIN = 2;
export const PROCEDURE_STAGES_MAX = 5;
/** 警告の場面: 注意の項目の数と字数の上限 */
export const WARNING_ALERTS_MAX = 4;
export const WARNING_LABEL_MAX = 14;
export const WARNING_TITLE_MAX = 6;

/** グラフ・コード・積み重ね・年表・前と後・ブラウザの枠の、個数と字数の上限 */
export const CHART_BARS_MIN = 2;
export const CHART_BARS_MAX = 5;
export const CHART_LABEL_MAX = 8;
export const SNIPPET_LINES_MAX = 6;
export const SNIPPET_LINE_MAX = 36;
export const SNIPPET_LANG_MAX = 8;
export const SNIPPET_MARKS_MAX = 2;
export const STACK_LAYERS_MIN = 2;
export const STACK_LAYERS_MAX = 5;
export const TIMELINE_POINTS_MIN = 2;
export const TIMELINE_POINTS_MAX = 5;
export const TIMELINE_WHEN_MAX = 6;
/** 前と後 (環境ごとの表): 行の数、項目名と、前・後のセルの字数の上限 (前と後で同じ上限) */
export const BEFORE_AFTER_ROWS_MIN = 2;
export const BEFORE_AFTER_ROWS_MAX = 4;
export const BEFORE_AFTER_LABEL_MAX = 8;
export const BEFORE_AFTER_CELL_MAX = 14;
/** 前と後の字数の差の上限 (長いほうが短いほうの何倍までか)。字数の差が 2 字以内なら、倍率は問わない */
export const BEFORE_AFTER_RATIO_MAX = 1.5;
export const BEFORE_AFTER_SLACK = 2;
/** メリット列挙: 項目の数、見出し・説明・数の単位の字数の上限 */
export const BENEFITS_MIN = 3;
export const BENEFITS_MAX = 5;
export const BENEFIT_HEAD_MAX = 7;
export const BENEFIT_TEXT_MAX = 20;
export const BROWSER_ITEMS_MIN = 2;
export const BROWSER_ITEMS_MAX = 6;
export const BROWSER_URL_MAX = 24;
export const BROWSER_TITLE_MAX = 12;
export const BROWSER_LABEL_MAX = 12;

/** 仕組みの場面: 登場するものと手順の上限、ラベルの字数の上限 */
export const MECH_ACTORS_MIN = 2;
export const MECH_ACTORS_MAX = 6;
export const MECH_STEPS_MAX = 6;
export const ACTOR_LABEL_MAX = 8;
export const ITEM_LABEL_MAX = 6;

/** 仕組みの手順の動き (語彙)。LLM はこの中から選んで並べ、描画が部品で動かす */
export const MECH_VERBS = [
  "send",
  "broadcast",
  "gather",
  "process",
  "transform",
  "split",
  "merge",
  "compare",
  "reject",
  "store",
  "repeat",
  "highlight",
  "appear",
  "vanish",
] as const;
export type MechVerb = (typeof MECH_VERBS)[number];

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

/**
 * つかみ: 題材の通信・流れの表現を中央に出し、その上に題の言葉を、枠なしのグリッチで 1 つ出す。`removed`・`lit` は、
 * 前の作りの名残で、描画では使わない (補助の言葉は、語りの中で出す)。
 */
export const HookScene = z.object({
  component: z.literal("hook"),
  removed: z.array(SceneItem).max(HOOK_REMOVED_MAX),
  lit: z.array(SceneItem).max(HOOK_LIT_MAX),
  /** グリッチで現れる題 (製品や技術の名前)。無ければ題材の名前 */
  title: z.string().min(1).max(TITLE_MAX).optional(),
  /** 題材の背景の模様。つかみの通信・流れの表現を選ぶ。台本は書かず、描画の入力を作るときに題材から決める */
  pattern: z.enum(["dots", "shield", "speed", "grid", "network", "pipeline", "ai"]).optional(),
});

/** つながりと通信: 中央と周りの節点を線で結び、光の粒が流れる。`reject` は弾く、`merge` は合わせる */
export const NetworkScene = z.object({
  component: z.literal("network"),
  nodes: z.array(SceneNode).min(NETWORK_NODES_MIN).max(NETWORK_NODES_MAX),
  flows: z.array(SceneFlow).max(NETWORK_FLOWS_MAX),
  reject: z.boolean().optional(),
  merge: z.boolean().optional(),
});

const ActorId = z.string().regex(/^[A-Za-z0-9_-]{1,12}$/, "英数字・`_`・`-` だけ (12 字まで)");

/** 仕組みの登場するもの。`group` が同じものは同じ色で、上下の層の配置では同じ層になる */
export const MechanismActor = z.object({
  id: ActorId,
  icon: Icon,
  label: z.string().min(1).max(ACTOR_LABEL_MAX),
  group: z.number().int().min(0).max(NETWORK_GROUP_MAX).optional(),
});
export type MechanismActor = z.infer<typeof MechanismActor>;

/**
 * 仕組みの手順。使う項目は動きで決まる (`mechanism.ts`)。
 * `lineId` は、その手順を語る文 (手順は、その文の時刻の中で動く)。
 */
export const MechanismStep = z.object({
  verb: z.enum(MECH_VERBS),
  from: ActorId.optional(),
  to: ActorId.optional(),
  targets: z
    .array(ActorId)
    .min(1)
    .max(MECH_ACTORS_MAX - 1)
    .optional(),
  /** 運ぶものの名前 */
  item: z.string().min(1).max(ITEM_LABEL_MAX).optional(),
  lineId: z.string().min(1).max(40),
});
export type MechanismStep = z.infer<typeof MechanismStep>;

/**
 * 仕組み: 登場するものと、動きの手順。台本の中では、`actors` を持つ場面が図を始め、
 * 続く文の `mechanism` の場面 (`actors` が空) は、前の図を残して手順だけを足す。
 */
export const MechanismScene = z.object({
  component: z.literal("mechanism"),
  actors: z.array(MechanismActor).max(MECH_ACTORS_MAX),
  steps: z.array(MechanismStep).max(MECH_STEPS_MAX),
});

/** 描画の入力の、仕組みの図。台本の続きの文をまとめて、1 つの図 (`actors`・`steps` の全部) にしたもの */
export const MechanismVisual = z.object({
  component: z.literal("mechanism"),
  actors: z.array(MechanismActor).min(MECH_ACTORS_MIN).max(MECH_ACTORS_MAX),
  steps: z.array(MechanismStep).min(1).max(MECH_STEPS_MAX),
  /** この区間 (語りの 1 文) の `lineId`。この文の手順だけが動き、前の文の手順は終わった状態で出る */
  lineId: z.string().min(1).max(40),
  /** 前の文の図の続きか (続きなら、ものは最初から出ていて、描き直さない) */
  continued: z.boolean().optional(),
  /** `steps` の先頭から、前の文までに語り終えた手順の数 (終わった状態で出る) */
  before: z.number().int().min(0).max(MECH_STEPS_MAX).optional(),
});
export type MechanismVisual = z.infer<typeof MechanismVisual>;

/** 比べる: 左右に並べ、項目が 1 つずつ埋まる。勝った側が光る */
export const VersusRow = z.object({
  label: z.string().min(1).max(VERSUS_ROW_LABEL_MAX),
  left: z.string().min(1).max(VERSUS_CELL_MAX),
  right: z.string().min(1).max(VERSUS_CELL_MAX),
  /** 勝った側。引き分けや優劣のない項目は書かない */
  win: z.enum(["left", "right"]).optional(),
});
export type VersusRow = z.infer<typeof VersusRow>;

export const VersusScene = z.object({
  component: z.literal("versus"),
  left: SceneItem,
  right: SceneItem,
  rows: z.array(VersusRow).min(VERSUS_ROWS_MIN).max(VERSUS_ROWS_MAX),
});

/** 手順: 段が順に進み、矢印が伸びる。今の段だけが強い */
export const ProcedureScene = z.object({
  component: z.literal("procedure"),
  stages: z.array(SceneItem).min(PROCEDURE_STAGES_MIN).max(PROCEDURE_STAGES_MAX),
});

/** 警告の項目。`icon` を書かなければ注意のアイコン */
export const WarningAlert = z.object({
  icon: Icon.optional(),
  label: z.string().min(1).max(WARNING_LABEL_MAX),
});
export type WarningAlert = z.infer<typeof WarningAlert>;

/** 警告: 注意の項目が赤く点滅して現れる。点滅は 1 回に 1 項目 */
export const WarningScene = z.object({
  component: z.literal("warning"),
  alerts: z.array(WarningAlert).min(1).max(WARNING_ALERTS_MAX),
  /** 上に出す見出し。無ければ「注意」 */
  title: z.string().min(1).max(WARNING_TITLE_MAX).optional(),
});

/** グラフ: 棒が伸びる。数は語りと照らす。良い方の棒が強調される */
export const ChartScene = z.object({
  component: z.literal("chart"),
  bars: z
    .array(
      z.object({
        label: z.string().min(1).max(CHART_LABEL_MAX),
        value: z.number().finite().nonnegative(),
      }),
    )
    .min(CHART_BARS_MIN)
    .max(CHART_BARS_MAX),
  unit: z.string().max(LABEL_MAX),
  /**
   * 良い方向。大きいほうが良い (`high`)、小さいほうが良い (`low`)。決めかねるときは書かない (強調しない)。
   * 強調は、良い方の棒に付く。
   */
  better: z.enum(["high", "low"]).optional(),
});

/** コード: 短い例が打ち込まれ、要所 (`marks`: 行の番号) が光る。記事のコードを写さない、説明のための短い例 */
export const SnippetScene = z.object({
  component: z.literal("snippet"),
  lines: z.array(z.string().min(1).max(SNIPPET_LINE_MAX)).min(1).max(SNIPPET_LINES_MAX),
  lang: z.string().max(SNIPPET_LANG_MAX).optional(),
  marks: z
    .array(
      z
        .number()
        .int()
        .min(0)
        .max(SNIPPET_LINES_MAX - 1),
    )
    .max(SNIPPET_MARKS_MAX)
    .optional(),
});

/** 積み重ね: 層が下から積み上がる (`layers` は下から上)。`focus` の層 (無ければ最後) が光る */
export const StackScene = z.object({
  component: z.literal("stack"),
  layers: z.array(SceneItem).min(STACK_LAYERS_MIN).max(STACK_LAYERS_MAX),
  focus: z
    .number()
    .int()
    .min(0)
    .max(STACK_LAYERS_MAX - 1)
    .optional(),
});

/** 年表: 時間の線に沿って点が進む。今の点が光る */
export const TimelineScene = z.object({
  component: z.literal("timeline"),
  points: z
    .array(
      z.object({
        when: z.string().min(1).max(TIMELINE_WHEN_MAX),
        label: z.string().min(1).max(LABEL_MAX),
      }),
    )
    .min(TIMELINE_POINTS_MIN)
    .max(TIMELINE_POINTS_MAX),
});

/**
 * 前と後: 項目の行のある表。行ごとに、項目名・前 (従来)・後 (今回) を持つ。前を読んでいる間は前だけを出し、
 * 後を語るときに、行ごとに順に後へ切り替わる。`cues` は、語りの中で各行が後へ変わる位置 (0〜1)。
 * 台本は書かず、描画の入力を作るときに、語りの文から決める。
 */
export const BeforeAfterScene = z.object({
  component: z.literal("beforeafter"),
  rows: z
    .array(
      z.object({
        label: z.string().min(1).max(BEFORE_AFTER_LABEL_MAX),
        before: z.string().min(1).max(BEFORE_AFTER_CELL_MAX),
        after: z.string().min(1).max(BEFORE_AFTER_CELL_MAX),
      }),
    )
    .min(BEFORE_AFTER_ROWS_MIN)
    .max(BEFORE_AFTER_ROWS_MAX),
  title: z.string().min(1).max(BROWSER_TITLE_MAX).optional(),
  cues: z.array(z.number().min(0).max(1)).max(BEFORE_AFTER_ROWS_MAX).optional(),
});

/** メリットの強調する数。`approx` は「約」を付ける。数は語りに出る数と同じ値にする */
export const BenefitStat = z.object({
  value: z.number().finite(),
  unit: z.string().min(1).max(LABEL_MAX),
  approx: z.boolean().optional(),
});
export type BenefitStat = z.infer<typeof BenefitStat>;

/**
 * メリット列挙: 3〜5 項目が 1 つずつ順に出て、今の項目が強い。各項目は、アイコン・短い見出し・1 行の説明と、
 * あれば強調する数。`cues` は、語りの中で各項目が出る位置 (0〜1)。台本は書かず、描画の入力を作るときに決める。
 */
export const BenefitsScene = z.object({
  component: z.literal("benefits"),
  benefits: z
    .array(
      z.object({
        icon: Icon,
        head: z.string().min(1).max(BENEFIT_HEAD_MAX),
        text: z.string().min(1).max(BENEFIT_TEXT_MAX),
        stat: BenefitStat.optional(),
      }),
    )
    .min(BENEFITS_MIN)
    .max(BENEFITS_MAX),
  cues: z.array(z.number().min(0).max(1)).max(BENEFITS_MAX).optional(),
});

/** ブラウザの枠: 画面風の枠の中に、ツールやサービスの画面の要素 (アイコンと短い文字) を出す */
export const BrowserScene = z.object({
  component: z.literal("browser"),
  url: z.string().min(1).max(BROWSER_URL_MAX),
  title: z.string().min(1).max(BROWSER_TITLE_MAX).optional(),
  tiles: z
    .array(z.object({ icon: Icon, label: z.string().min(1).max(BROWSER_LABEL_MAX) }))
    .min(BROWSER_ITEMS_MIN)
    .max(BROWSER_ITEMS_MAX),
});

/** 数字: 数え上がり、下に文字のチップ */
export const CounterScene = z.object({
  component: z.literal("counter"),
  value: z.number().finite(),
  unit: z.string().max(LABEL_MAX),
  chips: z.array(Label).max(COUNTER_CHIPS_MAX),
});

/** 締め: 題の言葉と下線だけのシンプルな見た目。問いの文は画面に出さない */
export const OutroScene = z.object({
  component: z.literal("outro"),
  question: z.string().min(1).max(QUESTION_MAX),
  /** 小さく戻す、冒頭の題の言葉。台本は書かず、描画の入力を作るときに、つかみの題か題材の名前から入れる */
  title: z.string().min(1).max(TITLE_MAX).optional(),
});

/** 予備: 要点 (今の箇条書きの見せ方) */
export const PointsScene = z.object({
  component: z.literal("points"),
  items: z.array(z.string().min(1).max(POINT_MAX)).min(POINTS_MIN).max(POINTS_MAX),
});

/** 描画の入力に入る、場面の部品。要点は、今の箇条書き (`bullets`) で描く */
export const RenderSceneVisuals = [
  HookScene,
  NetworkScene,
  CounterScene,
  OutroScene,
  MechanismVisual,
  VersusScene,
  ProcedureScene,
  WarningScene,
  ChartScene,
  SnippetScene,
  StackScene,
  TimelineScene,
  BeforeAfterScene,
  BenefitsScene,
  BrowserScene,
] as const;

export const SCENE_TYPES = [
  "hook",
  "network",
  "mechanism",
  "counter",
  "outro",
  "versus",
  "procedure",
  "warning",
  "chart",
  "snippet",
  "stack",
  "timeline",
  "beforeafter",
  "benefits",
  "browser",
  "points",
] as const;
export type SceneType = (typeof SCENE_TYPES)[number];

/** テロップの文字数の上限 (改行・空白を含む)。字数の上限 (設定) より十分に大きい、形だけの上限 */
export const CAPTION_SHAPE_MAX = 60;

/** 1 つの場面がまたがれる文の数の上限 (語りで 8〜15 秒) */
export const SCENE_LINES_MAX = 4;

/** 文 1 つのテロップ。`caption` は語りの要点を縮めた 1〜2 行、`highlights` はその中の光らせる語 */
export const LineCaption = z.object({
  caption: z.string().min(1).max(CAPTION_SHAPE_MAX),
  highlights: z.array(z.string().min(1).max(CAPTION_SHAPE_MAX)).max(2).optional(),
});
export type LineCaption = z.infer<typeof LineCaption>;

/**
 * 場面に付く、文の情報。`lineIds` は、この場面が画面に出ている間に語る Shorts のセリフの id
 * (語りの順に続いた 1〜`SCENE_LINES_MAX` 個)。`captions` は、文ごとのテロップ (`lineIds` と同じ順。足りない文は語りから作る)。
 */
const OfLine = {
  lineIds: z.array(z.string().min(1).max(40)).min(1).max(SCENE_LINES_MAX),
  captions: z.array(LineCaption).max(SCENE_LINES_MAX).optional(),
};

/**
 * 1 文 = 1 場面の古い形 (`lineId` と、場面の `caption`・`highlights`) を、`lineIds`・`captions` の形にする。
 * すでに新しい形のもの・オブジェクトでないものは、そのまま返す。
 */
export function upgradeScene(input: unknown): unknown {
  if (input === null || typeof input !== "object" || Array.isArray(input)) return input;
  const raw = input as Record<string, unknown>;
  if ("lineIds" in raw || typeof raw["lineId"] !== "string") return input;
  const { lineId, caption, highlights, ...rest } = raw;
  return {
    ...rest,
    lineIds: [lineId],
    ...(typeof caption === "string"
      ? { captions: [{ caption, ...(Array.isArray(highlights) ? { highlights } : {}) }] }
      : {}),
  };
}

/** 台本が持つ場面。1 つの場面は、続く複数の文にまたがれる。古い形 (`lineId`) も読める */
const SceneShape = z.discriminatedUnion("component", [
  HookScene.extend(OfLine),
  NetworkScene.extend(OfLine),
  MechanismScene.extend(OfLine),
  CounterScene.extend(OfLine),
  OutroScene.extend(OfLine),
  VersusScene.extend(OfLine),
  ProcedureScene.extend(OfLine),
  WarningScene.extend(OfLine),
  ChartScene.extend(OfLine),
  SnippetScene.extend(OfLine),
  StackScene.extend(OfLine),
  TimelineScene.extend(OfLine),
  BeforeAfterScene.extend(OfLine),
  BenefitsScene.extend(OfLine),
  BrowserScene.extend(OfLine),
  PointsScene.extend(OfLine),
]);
export type Scene = z.infer<typeof SceneShape>;
export const Scene = z.preprocess(upgradeScene, SceneShape);

/**
 * 文の id から、その文を含む場面を引く表。仕組みの図の決まり (`resolveMechanisms`) は文ごとに場面を見るので、
 * 複数の文にまたがる仕組みの場面は、先頭の文にその場面、続く文に「ものも手順も空の続き」を置く。
 */
export function scenesByLine(scenes: readonly Scene[]): Map<string, Scene> {
  const map = new Map<string, Scene>();
  for (const scene of scenes) {
    scene.lineIds.forEach((id, i) => {
      if (i === 0) map.set(id, scene);
      else if (scene.component === "mechanism") {
        map.set(id, { component: "mechanism", actors: [], steps: [], lineIds: [id] });
      } else map.set(id, scene);
    });
  }
  return map;
}

/** 場面の部品の `component` の値 (描画の入力の側) */
export const SCENE_COMPONENTS: readonly string[] = [
  "hook",
  "network",
  "mechanism",
  "counter",
  "outro",
  "versus",
  "procedure",
  "warning",
  "chart",
  "snippet",
  "stack",
  "timeline",
  "beforeafter",
  "benefits",
  "browser",
];

/**
 * 場面を、描画の入力の部品にする。要点は、今の箇条書き (`bullets`)。
 * 仕組みの場面は、続きの文とまとめて決める (`resolveMechanisms`) ので、ここでは扱わない (`undefined`)。
 */
export function sceneToVisual(
  scene: Scene,
):
  | z.infer<typeof HookScene>
  | z.infer<typeof NetworkScene>
  | z.infer<typeof CounterScene>
  | z.infer<typeof OutroScene>
  | z.infer<typeof VersusScene>
  | z.infer<typeof ProcedureScene>
  | z.infer<typeof WarningScene>
  | z.infer<typeof ChartScene>
  | z.infer<typeof SnippetScene>
  | z.infer<typeof StackScene>
  | z.infer<typeof TimelineScene>
  | z.infer<typeof BeforeAfterScene>
  | z.infer<typeof BenefitsScene>
  | z.infer<typeof BrowserScene>
  | { component: "bullets"; items: string[] }
  | undefined {
  switch (scene.component) {
    case "mechanism":
      return undefined;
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
    case "versus":
      return { component: "versus", left: scene.left, right: scene.right, rows: scene.rows };
    case "procedure":
      return { component: "procedure", stages: scene.stages };
    case "warning":
      return {
        component: "warning",
        alerts: scene.alerts,
        ...(scene.title === undefined ? {} : { title: scene.title }),
      };
    case "chart":
      return {
        component: "chart",
        bars: scene.bars,
        unit: scene.unit,
        ...(scene.better === undefined ? {} : { better: scene.better }),
      };
    case "snippet":
      return {
        component: "snippet",
        lines: scene.lines,
        ...(scene.lang === undefined ? {} : { lang: scene.lang }),
        ...(scene.marks === undefined ? {} : { marks: scene.marks }),
      };
    case "stack":
      return {
        component: "stack",
        layers: scene.layers,
        ...(scene.focus === undefined ? {} : { focus: scene.focus }),
      };
    case "timeline":
      return { component: "timeline", points: scene.points };
    case "beforeafter":
      return {
        component: "beforeafter",
        rows: scene.rows,
        ...(scene.title === undefined ? {} : { title: scene.title }),
      };
    case "benefits":
      return { component: "benefits", benefits: scene.benefits };
    case "browser":
      return {
        component: "browser",
        url: scene.url,
        ...(scene.title === undefined ? {} : { title: scene.title }),
        tiles: scene.tiles,
      };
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
