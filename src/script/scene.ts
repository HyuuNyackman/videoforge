import {
  CAPTION_CHARS_DEFAULT,
  CAPTION_LINE_CHARS,
  cleanCaption,
  cleanHighlights,
  fallbackCaption,
} from "../render/caption.js";
import { ICON_NAMES, resolveIconName } from "../render/icon-names.js";
import {
  ACTOR_LABEL_MAX,
  COUNTER_CHIPS_MAX,
  FLOW_KINDS,
  FLOW_LABEL_MAX,
  HOOK_LIT_MAX,
  HOOK_REMOVED_MAX,
  ITEM_LABEL_MAX,
  LABEL_MAX,
  MECH_ACTORS_MAX,
  MECH_STEPS_MAX,
  MECH_VERBS,
  NETWORK_FLOWS_MAX,
  NETWORK_GROUP_MAX,
  NETWORK_NODES_MAX,
  NETWORK_NODES_MIN,
  POINTS_MAX,
  POINT_MAX,
  QUESTION_MAX,
  TITLE_MAX,
  VERSUS_CELL_MAX,
  VERSUS_ROWS_MAX,
  VERSUS_ROWS_MIN,
  VERSUS_ROW_LABEL_MAX,
  PROCEDURE_STAGES_MAX,
  PROCEDURE_STAGES_MIN,
  WARNING_ALERTS_MAX,
  WARNING_LABEL_MAX,
  WARNING_TITLE_MAX,
  CHART_BARS_MAX,
  CHART_LABEL_MAX,
  SNIPPET_LANG_MAX,
  SNIPPET_LINES_MAX,
  SNIPPET_LINE_MAX,
  SNIPPET_MARKS_MAX,
  STACK_LAYERS_MAX,
  TIMELINE_POINTS_MAX,
  TIMELINE_WHEN_MAX,
  BEFORE_AFTER_CELL_MAX,
  BEFORE_AFTER_LABEL_MAX,
  BEFORE_AFTER_ROWS_MAX,
  BEFORE_AFTER_ROWS_MIN,
  BEFORE_AFTER_RATIO_MAX,
  BEFORE_AFTER_SLACK,
  BENEFITS_MAX,
  BENEFITS_MIN,
  BENEFIT_HEAD_MAX,
  BENEFIT_TEXT_MAX,
  BROWSER_ITEMS_MAX,
  BROWSER_LABEL_MAX,
  BROWSER_TITLE_MAX,
  BROWSER_URL_MAX,
  SCENE_LINES_MAX,
  SCENE_TYPES,
  Scene,
  pointsFromText,
  scenesByLine,
  upgradeScene,
  type BenefitStat,
  type MechanismActor,
  type MechanismStep,
} from "../render/scene.js";
import { resolveMechanisms, stepActors } from "../render/mechanism.js";
import { chartProblem, counterProblem } from "./counter-check.js";
import { RISK_WORDS, WARNING_MAX_PER_VIDEO, warningProblem } from "./risk-words.js";

/** LLM に見せる、場面の型の説明 (プロンプトに入れる)。`captionChars` はテロップの字数の上限 */
export function sceneGuide(captionChars: number = CAPTION_CHARS_DEFAULT): string {
  return [
    "## Shorts の場面",
    "- `shorts.scenes` に、Shorts で読むセリフ (`hook`・`sectionIds` の節のセリフ・`outro`) を、語りの順に、場面ごとにまとめて入れる。1 つの場面は、続く 1〜4 文 (語りで 8〜15 秒) にまたがり、`lineIds` にそのセリフの `id` を語りの順に並べる。どのセリフも、ちょうど 1 つの場面に入れる。",
    "- 場面は 4〜6 個に絞る。数秒ごとに画面を切り替えず、1 つの場面の中で、項目や行が語りに合わせて順に出る形にする。構成は、つかみ (1〜2 文) → 説明 (何が起きたか。「一般提供になった」などの事実はここ) → 中身の場面 2〜3 つ (前と後・仕組み・メリット列挙など。各 2〜4 文) → 締め (1 文)。",
    "- 場面が複数の文にまたがるときは、語りの順と画面の項目の順をそろえる。`beforeafter` の行、`benefits` の項目、`procedure` の段は、またがる文の中で、その言葉が出る順に並べる。",
    "- 場面の型 (`component`) は、内容に合うものを選ぶ: `hook` (つかみ)、`mechanism` (仕組み。記事の動きを手順で見せる)、`network` (つながりと通信。動きの順がないとき)、`counter` (数字)、`outro` (締め。画面には題の言葉だけが小さく戻る。`question` は短く)、`versus` (比べる)、`procedure` (手順)、`warning` (警告。リスクの語があるときだけ)、`chart` (グラフ)、`snippet` (コード)、`stack` (積み重ね。層が主題のとき)、`timeline` (年表)、`beforeafter` (前と後。環境や項目ごとの、従来と今回の表)、`benefits` (メリット列挙)、`browser` (ブラウザの枠)、`points` (要点。ほかに合う型がないとき)。",
    "- `versus`・`procedure`・`warning` と、`chart`・`snippet`・`stack`・`timeline`・`beforeafter`・`benefits`・`browser` は、題材に合う文にだけ使う。毎回使わない。合う文がなければ使わず、1 本の中で同じ型を続けない。使い分け: 新旧や他のツールとの違いを語る文は `versus`、使い方や処理の順を語る文は `procedure`、リスク・脆弱性・非推奨・破壊的変更などの語がある文だけ `warning` (1 本の動画に最大 1 回。「注意してください」だけの文には使わない。ほかの注意点は `points`)、語りに出る数の比べ (性能・伸び) は `chart`、新しい書き方やコマンドは `snippet`、技術の構成 (層) が主題のときだけ `stack`、発表までの経緯は `timeline`、従来から変わったこと (環境や項目ごとの違い) は `beforeafter`、利点・効果の列挙 (3〜5 個) は `benefits`、ツールやサービスの画面は `browser`。仕組みの動き (誰が誰へ何を送るか) は `mechanism`。",
    "- 画面の型は、文の役割から決める: 困りごと・今まで → `beforeafter` (環境や項目ごとに、従来と今回を並べる) か `versus`、仕組み → `mechanism`・`procedure`、変わった点・利点 → `benefits` (利点を 3〜5 個並べる)、数字 → 数を含む利点は `benefits` の項目の `stat` に入れる (`counter` は、数が主役の題材のときだけ。1 本に最大 1 回。`benefits` があれば使わない)、注意 → `warning`、使い方 → `snippet` か `browser`。",
    "- `points` は、ほかの型が合わないときだけで、1 本の Shorts に最大 1 回。`benefits` で代わりになるときは使わない。`stack` は、技術の構成 (層) が主題のときだけで、`beforeafter` で足りるときは使わない (1 本に最大 1 回)。「つかみ・要点・要点・要点・締め」のような並びにしない。",
    "- 記事の仕組みや流れを語る文には、`network` より `mechanism` を使う。記事ごとに、登場するものと手順を考え、同じ動きの繰り返しにしない。",
    "- 最初のセリフ (`hook`) は `hook` の型、最後のセリフ (`outro`) は `outro` の型にする。",
    `- アイコンは、次の名前だけで指定する。ここにない名前は使わない: ${ICON_NAMES.join("、")}`,
    `- ラベルは短く (${LABEL_MAX} 字まで)。語りにない固有名詞や数字は入れない。`,
    "- 型ごとのデータ (使う項目だけ入れる):",
    `  - \`hook\`: 画面には、題の言葉 (グリッチ) と、題材に合った動く表現 (描画が自動で付ける) が出る。\`title\` (題。製品や技術の名前。${TITLE_MAX} 字まで。必ず入れる) だけを書く。\`lit\`・\`removed\` は使わない (空にする)。補助の言葉は、語りの中で言う。例: {"component":"hook","lineIds":["h1"],"title":"Bolt","lit":[],"removed":[]}`,
    `  - \`network\`: \`nodes\` (${NETWORK_NODES_MIN}〜${NETWORK_NODES_MAX} 個。先頭が中央、あとは周り。{ icon, label, group: 0〜${NETWORK_GROUP_MAX} の組 })、\`flows\` (${NETWORK_FLOWS_MAX} 本まで。{ from, to, label, kind }。from・to は nodes の番号、label は運ぶもの (${FLOW_LABEL_MAX} 字まで)、kind は ${FLOW_KINDS.join("・")})、\`reject\` (外れたものを弾く場面なら true)、\`merge\` (結果を 1 つに合わせる場面なら true)。例: {"component":"network","lineIds":["a1"],"nodes":[{"icon":"server","label":"中央"},{"icon":"laptop","label":"PC1","group":0},{"icon":"laptop","label":"PC2","group":0}],"flows":[{"from":0,"to":1,"label":"データ","kind":"data"},{"from":2,"to":0,"label":"結果","kind":"result"}],"merge":true}`,
    `  - \`mechanism\` (仕組み): 登場するもの \`actors\` (2〜${MECH_ACTORS_MAX} 個。{ id, icon, label (${ACTOR_LABEL_MAX} 字まで), group (0〜${NETWORK_GROUP_MAX} の組。任意) }。id は英数字 12 字まで) と、動きの手順 \`steps\` (全体で ${MECH_STEPS_MAX} 個まで。{ verb, from, to, targets, item, lineId })。記事の仕組みを 3〜${MECH_STEPS_MAX} 手順に分け、語りの順に並べる。`,
    `    - \`lineId\` は、その手順を語るセリフの id。\`from\`・\`to\`・\`targets\` は actors の id (\`targets\` は「,」で区切った複数の id)。\`item\` は運ぶものの名前 (${ITEM_LABEL_MAX} 字まで)。`,
    "    - 仕組みは、続く複数のセリフにまたがる 1 つの場面にまとめてよい (`lineIds` に並べ、手順の `lineId` はその中のセリフの id)。この場合、図は文ごとの区間に分かれて動く。",
    '    - 続くセリフが同じ仕組みの続きなら、そのセリフの場面は `component: "mechanism"` で `actors` を空にする。前の図を残して、手順だけが足される。手順は、図を始める場面にまとめて書いても、続きの場面に分けて書いてもよい (全体で上限まで)。',
    `    - \`verb\` は次のどれか: \`send\` (from から to へ運ぶ)、\`broadcast\` (from から targets へ配る)、\`gather\` (targets から to へ集める)、\`process\` (from か targets が処理する。進捗の輪が回る)、\`transform\` (from から to へ運びながら、運ぶものの形・色・名前 (item) が変わる)、\`split\` (from の運ぶものを targets へ分ける)、\`merge\` (targets のものを to で 1 つに合わせる)、\`compare\` (targets を並べて比べ、印を付ける)、\`reject\` (from だけなら、from が赤くなって外へ飛ぶ。from と to なら、to が運ばれたものを弾く)、\`store\` (to が運ばれたものを箱に積む。from だけなら from が積む)、\`repeat\` (前の手順を速く繰り返す)、\`highlight\` (from か targets の枠が光る)、\`appear\` / \`vanish\` (from か targets が現れる / 消える)。`,
    '    - 例 A (分散学習。語り a1「サーバーが仕事を配り、各パソコンが手元のデータで学習します。」、a2「戻った差分を比べて、外れたものを捨て、残りを 1 つにまとめます。」): {"component":"mechanism","lineIds":["a1"],"actors":[{"id":"srv","icon":"server","label":"サーバー","group":0},{"id":"pc1","icon":"laptop","label":"PC1","group":1},{"id":"pc2","icon":"laptop","label":"PC2","group":1},{"id":"pc3","icon":"laptop","label":"PC3","group":1}],"steps":[{"verb":"broadcast","from":"srv","targets":"pc1,pc2,pc3","item":"モデル","lineId":"a1"},{"verb":"process","targets":"pc1,pc2,pc3","lineId":"a1"},{"verb":"gather","targets":"pc1,pc2,pc3","to":"srv","item":"差分","lineId":"a2"},{"verb":"compare","targets":"pc1,pc2,pc3","lineId":"a2"},{"verb":"reject","from":"pc3","lineId":"a2"},{"verb":"merge","targets":"pc1,pc2","to":"srv","lineId":"a2"}]} に続けて、a2 の場面は {"component":"mechanism","lineIds":["a2"],"actors":[],"steps":[]}',
    '    - 例 B (認証の流れ。語り b1「利用者がログインを押すと、アプリは認証サーバーへ案内します。」、b2「許可すると一時コードが届き、トークンに交換されます。」、b3「アプリはそのトークンで、API から情報を受け取ります。」): {"component":"mechanism","lineIds":["b1"],"actors":[{"id":"user","icon":"user","label":"利用者","group":0},{"id":"app","icon":"monitor","label":"アプリ","group":1},{"id":"auth","icon":"key","label":"認証サーバー","group":2},{"id":"api","icon":"server","label":"API","group":2}],"steps":[{"verb":"send","from":"user","to":"app","item":"ログイン","lineId":"b1"},{"verb":"send","from":"app","to":"auth","item":"案内","lineId":"b1"},{"verb":"send","from":"auth","to":"app","item":"コード","lineId":"b2"},{"verb":"transform","from":"app","to":"auth","item":"トークン","lineId":"b2"},{"verb":"send","from":"app","to":"api","item":"トークン","lineId":"b3"},{"verb":"send","from":"api","to":"app","item":"情報","lineId":"b3"}]} に続けて、b2・b3 の場面は actors と steps を空にした mechanism',
    `  - \`counter\`: \`value\` (数。語りに出てくる量 (人数、件数、倍率、パラメータの数など) だけ。日付・年・版は使わない。語りの数と同じ値にする。例: 「約 6 億 5,800 万」なら 658000000)、\`unit\` (単位。空にしない)、\`chips\` (関連する語。${COUNTER_CHIPS_MAX} 個まで)。例: {"component":"counter","lineIds":["c1"],"value":12,"unit":"倍速い","chips":["Rust 製","単体バイナリ"]}`,
    `  - \`versus\` (比べる): \`left\`・\`right\` (比べる 2 つ。{ icon, label })、\`rows\` (項目の行。${VERSUS_ROWS_MIN}〜${VERSUS_ROWS_MAX} 個。{ label (項目名。${VERSUS_ROW_LABEL_MAX} 字まで)、left・right (それぞれの値。${VERSUS_CELL_MAX} 字まで)、win (勝った側。"left" か "right"。優劣がなければ書かない) })。語りにない数字や事実は入れない。例: {"component":"versus","lineIds":["v1"],"left":{"icon":"terminal","label":"新ツール"},"right":{"icon":"terminal","label":"従来"},"rows":[{"label":"速さ","left":"速い","right":"ふつう","win":"left"},{"label":"設定","left":"不要","right":"必要","win":"left"},{"label":"拡張","left":"少なめ","right":"豊富","win":"right"}]}`,
    `  - \`procedure\` (手順): \`stages\` (順に進む段。${PROCEDURE_STAGES_MIN}〜${PROCEDURE_STAGES_MAX} 個。{ icon, label })。語りの順に並べる。例: {"component":"procedure","lineIds":["p1"],"stages":[{"icon":"download","label":"入れる"},{"icon":"terminal","label":"実行する"},{"icon":"check","label":"結果を見る"}]}`,
    `  - \`warning\` (警告。使う条件: 語りに ${RISK_WORDS.slice(0, 8).join("・")} などの語があるときだけ。1 本の動画に最大 ${WARNING_MAX_PER_VIDEO} 回): \`alerts\` (注意の項目。1〜${WARNING_ALERTS_MAX} 個。{ icon (任意)、label (${WARNING_LABEL_MAX} 字まで。短い言い切り) })、\`title\` (見出し。${WARNING_TITLE_MAX} 字まで。任意で、無ければ「注意」)。例: {"component":"warning","lineIds":["w1"],"alerts":[{"icon":"key","label":"鍵を公開しない"},{"icon":"lock","label":"権限は最小に"}]}`,
    `  - \`chart\` (グラフ): \`bars\` (棒。2〜${CHART_BARS_MAX} 個。{ label (${CHART_LABEL_MAX} 字まで)、value (数) })、\`unit\` (単位。空でもよい)、\`better\` (良い方向。"high" = 大きいほうが良い (処理速度・件数など)、"low" = 小さいほうが良い (時間・遅延・料金・容量など)。決めかねるときは書かない。強調は良い方の棒に付く)。value は、語りに出てくる数と同じ値だけ (日付・年・版は使わない。語りにない数は入れない)。例: {"component":"chart","lineIds":["g1"],"bars":[{"label":"旧版","value":800},{"label":"新版","value":300}],"unit":"ms","better":"low"}`,
    `  - \`snippet\` (コード): \`lines\` (短い例の行。1〜${SNIPPET_LINES_MAX} 行、各 ${SNIPPET_LINE_MAX} 字まで)、\`lang\` (言語名。${SNIPPET_LANG_MAX} 字まで。任意)、\`marks\` (光らせる行の番号。0 始まり、${SNIPPET_MARKS_MAX} 個まで。任意)。記事のコードを写さず、説明のための短い自作の例にする。例: {"component":"snippet","lineIds":["c1"],"lang":"bash","lines":["$ tool init","$ tool run --fast"],"marks":[1]}`,
    `  - \`stack\` (積み重ね): \`layers\` (下から上の順の層。${2}〜${STACK_LAYERS_MAX} 個。{ icon, label })、\`focus\` (光らせる層の番号。0 始まり。任意)。例: {"component":"stack","lineIds":["k1"],"layers":[{"icon":"server","label":"基盤"},{"icon":"layers","label":"実行環境"},{"icon":"code","label":"アプリ"}],"focus":1}`,
    `  - \`timeline\` (年表): \`points\` (時間の順の点。2〜${TIMELINE_POINTS_MAX} 個。{ when (いつ。${TIMELINE_WHEN_MAX} 字まで。「最初」「半年後」「今」など)、label (出来事。${LABEL_MAX} 字まで) })。例: {"component":"timeline","lineIds":["t1"],"points":[{"when":"最初","label":"試作"},{"when":"半年後","label":"公開"},{"when":"今","label":"新版"}]}`,
    `  - \`beforeafter\` (前と後。環境や項目ごとの表): \`rows\` (行。${BEFORE_AFTER_ROWS_MIN}〜${BEFORE_AFTER_ROWS_MAX} 個。{ label (項目や環境の名前。${BEFORE_AFTER_LABEL_MAX} 字まで)、before (従来)、after (今回) })、\`title\` (表の名前。${BROWSER_TITLE_MAX} 字まで。任意)。before と after は、どちらも ${BEFORE_AFTER_CELL_MAX} 字まで。字数をそろえる (長いほうが短いほうの ${BEFORE_AFTER_RATIO_MAX} 倍まで。差が ${BEFORE_AFTER_SLACK} 字以内ならよい)。長いときは短く言い換える。語りは、従来 (before) を順に言ってから、今回 (after) を言う。語りにない固有名詞や数字は入れない。画面では、前を読む間は前だけが出て、後を語るときに行ごとに順に後へ変わる。例: {"component":"beforeafter","lineIds":["b1"],"title":"動かす土台","rows":[{"label":"Mac","before":"Apple の仮想化","after":"自前の基盤"},{"label":"Windows","before":"WSL 2 など","after":"自前の基盤"},{"label":"Linux","before":"QEMU (KVM)","after":"自前の基盤"}]}`,
    `  - \`benefits\` (メリット列挙): \`benefits\` (利点。${BENEFITS_MIN}〜${BENEFITS_MAX} 個。{ icon, head (短い見出し。${BENEFIT_HEAD_MAX} 字まで)、text (1 行の説明。${BENEFIT_TEXT_MAX} 字まで)、stat (強調する数。任意。{ value (数。語りに出る数と同じ値にする。日付・年・版は使わない)、unit (単位。空にしない)、approx (「約」を付けるなら true。任意) }) })。語りの順に並べ、見出しの言葉は語りにも出す。1 つずつ順に出て、今の項目が強い。数のある利点は、数を \`stat\` に入れる。例: {"component":"benefits","lineIds":["m1"],"benefits":[{"icon":"zap","head":"速さ","text":"検索が速くなる","stat":{"value":7,"unit":"倍","approx":true}},{"icon":"shield","head":"分離性","text":"環境が互いに影響しない"},{"icon":"check","head":"安定性","text":"動きが安定する"}]}`,
    `  - \`browser\` (ブラウザの枠): \`url\` (見せるアドレス。${BROWSER_URL_MAX} 字まで。実在のものにせず、例のアドレスにする)、\`title\` (ページの見出し。${BROWSER_TITLE_MAX} 字まで。任意)、\`tiles\` (画面の要素。2〜${BROWSER_ITEMS_MAX} 個。{ icon, label (${BROWSER_LABEL_MAX} 字まで) })。例: {"component":"browser","lineIds":["w1"],"url":"example.app/home","title":"ホーム","tiles":[{"icon":"search","label":"検索"},{"icon":"chart","label":"集計"}]}`,
    `  - \`outro\`: \`question\` (視聴者への問いの一文。${QUESTION_MAX} 字まで)。例: {"component":"outro","lineIds":["o1"],"question":"あなたのPCも、参加できますか?"}`,
    `  - \`points\`: \`items\` (要点の語。${POINTS_MAX} 個まで、各 ${POINT_MAX} 字まで)`,
    "- 文ごとに、画面に出すテロップ `caption` と、その中の光らせる語 `highlights` を、場面の `captions` に `lineIds` と同じ順で入れる (文の数だけ)。語りの全文は画面に出さない。",
    `  - \`captions[].caption\`: 語りの要点を縮めた 1〜2 行。1 行は ${CAPTION_LINE_CHARS} 字前後、合計で ${captionChars} 字まで (空白と改行は数えない)。句読点 (、。) は付けず、区切りは空白か改行。語りの中身と食い違わず、語りにない事実や語を足さない。`,
    "  - `captions[].highlights`: `caption` の中の、目立たせたい語 (caption にある文字列そのまま)。0〜2 個。",
    '  - 例 1: 語り「戻ってきた 3 つの差分を比べて、外れたものを捨て、残りを全体のモデルにまとめます。」→ caption「3 つの差分を比べて\n外れ値は捨てる」、highlights ["外れ値は捨てる"]',
    '  - 例 2: 語り「世界中のパソコンが、1 つの大きな AI を一緒に育てます。」→ caption「世界中のPCで\n1 つの AI を育てる」、highlights ["世界中のPC"]',
    '  - 例 3: 語り「あなたのパソコンも、参加してみませんか。」→ caption「あなたのPCも\n参加してみませんか」、highlights ["参加"]',
  ].join("\n");
}

/** JSON モードのプロンプトに足す、使える値の注意 */
export const SCENE_NOTE = `\`shorts.scenes[].component\` は、次のどれかだけです: ${SCENE_TYPES.join("、")}。\`icon\` は、指定の一覧の名前だけです。`;

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/** `shorts.scenes` の 1 つぶんの、構造化出力のスキーマ。型ごとの項目を 1 つのオブジェクトにまとめる */
const ITEM = {
  type: "object",
  properties: { icon: { type: "string" }, label: { type: "string" } },
  required: ["icon", "label"],
};

const SCENE_JSON_SCHEMA = {
  type: "object",
  properties: {
    lineIds: { type: "array", items: { type: "string" } },
    // 文ごとのテロップ (`lineIds` と同じ順)
    captions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          caption: { type: "string" },
          highlights: { type: "array", items: { type: "string" } },
        },
        required: ["caption"],
      },
    },
    // 型の数が増えたので、`enum` にせず文字列にする (長い `enum` は断られることがある)。使える型は `SCENE_NOTE` で伝え、外れた型は要点にする
    component: { type: "string" },
    removed: { type: "array", items: ITEM },
    lit: { type: "array", items: ITEM },
    nodes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          icon: { type: "string" },
          label: { type: "string" },
          group: { type: "integer" },
        },
        required: ["icon", "label"],
      },
    },
    flows: {
      type: "array",
      items: {
        type: "object",
        properties: {
          from: { type: "integer" },
          to: { type: "integer" },
          label: { type: "string" },
          kind: { type: "string", enum: [...FLOW_KINDS] },
        },
        required: ["from", "to"],
      },
    },
    reject: { type: "boolean" },
    merge: { type: "boolean" },
    actors: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          icon: { type: "string" },
          label: { type: "string" },
          group: { type: "integer" },
        },
        required: ["id", "icon", "label"],
      },
    },
    // `targets` は、「,」で区切った id の 1 つの文字列 (配列の入れ子を深くしない)。`verb` の語彙は、プロンプトで伝える
    steps: {
      type: "array",
      items: {
        type: "object",
        properties: {
          verb: { type: "string" },
          from: { type: "string" },
          to: { type: "string" },
          targets: { type: "string" },
          item: { type: "string" },
          lineId: { type: "string" },
        },
        required: ["verb", "lineId"],
      },
    },
    value: { type: "number" },
    title: { type: "string" },
    unit: { type: "string" },
    chips: { type: "array", items: { type: "string" } },
    question: { type: "string" },
    items: { type: "array", items: { type: "string" } },
    left: ITEM,
    right: ITEM,
    rows: {
      type: "array",
      items: {
        type: "object",
        properties: {
          label: { type: "string" },
          left: { type: "string" },
          right: { type: "string" },
          win: { type: "string", enum: ["left", "right"] },
          // 前と後 (`beforeafter`) の行
          before: { type: "string" },
          after: { type: "string" },
        },
        required: ["label"],
      },
    },
    stages: { type: "array", items: ITEM },
    benefits: {
      type: "array",
      items: {
        type: "object",
        properties: {
          icon: { type: "string" },
          head: { type: "string" },
          text: { type: "string" },
          stat: {
            type: "object",
            properties: {
              value: { type: "number" },
              unit: { type: "string" },
              approx: { type: "boolean" },
            },
            required: ["value", "unit"],
          },
        },
        required: ["icon", "head", "text"],
      },
    },
    bars: {
      type: "array",
      items: {
        type: "object",
        properties: { label: { type: "string" }, value: { type: "number" } },
        required: ["label", "value"],
      },
    },
    better: { type: "string" },
    lines: { type: "array", items: { type: "string" } },
    lang: { type: "string" },
    marks: { type: "array", items: { type: "integer" } },
    layers: { type: "array", items: ITEM },
    focus: { type: "integer" },
    points: {
      type: "array",
      items: {
        type: "object",
        properties: { when: { type: "string" }, label: { type: "string" } },
        required: ["when", "label"],
      },
    },
    url: { type: "string" },
    tiles: { type: "array", items: ITEM },
    alerts: {
      type: "array",
      items: {
        type: "object",
        properties: { icon: { type: "string" }, label: { type: "string" } },
        required: ["label"],
      },
    },
  },
  required: ["lineIds", "component"],
};

/**
 * 構造化出力に渡すスキーマの `shorts.scenes` を、型ごとの項目をまとめた 1 つのオブジェクトの配列にする。
 * 判別つきの union (`anyOf`) や、長い `enum` は、API が断ることがあるため使わない。
 * 型ごとの必須の項目と上限は、受け取ったあとの検証 (`normalizeScenes` と Zod) に任せる。
 */
export function withScenes(schema: Record<string, unknown>): Record<string, unknown> {
  const properties = schema["properties"];
  const shorts = isObject(properties) ? properties["shorts"] : undefined;
  if (!isObject(shorts) || !isObject(shorts["properties"])) return schema;
  shorts["properties"]["scenes"] = { type: "array", items: SCENE_JSON_SCHEMA };
  const required = Array.isArray(shorts["required"]) ? (shorts["required"] as string[]) : [];
  if (!required.includes("scenes")) shorts["required"] = [...required, "scenes"];
  return schema;
}

const clip = (text: string, max: number): string => [...text.trim()].slice(0, max).join("");

const str = (value: unknown): string => (typeof value === "string" ? value : "");

function items(value: unknown, max: number): Json[] {
  return Array.isArray(value) ? value.filter(isObject).slice(0, max) : [];
}

const intIn = (value: unknown, max: number): number | undefined =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= max
    ? value
    : undefined;

function iconItem(raw: Json): { icon: string; label: string } | undefined {
  const label = clip(str(raw["label"]), LABEL_MAX);
  if (label === "") return undefined;
  return { icon: resolveIconName(str(raw["icon"])), label };
}

/** 場面 1 つを、上限に収まる形にする。作れなければ無し (呼ぶ側が要点にする) */
function repairScene(raw: Json, lineIds: string[]): unknown {
  const component = raw["component"];
  switch (component) {
    case "hook": {
      const removed = items(raw["removed"], HOOK_REMOVED_MAX).flatMap((i) => iconItem(i) ?? []);
      const lit = items(raw["lit"], HOOK_LIT_MAX).flatMap((i) => iconItem(i) ?? []);
      const title = clip(str(raw["title"]), TITLE_MAX);
      return { component, lineIds, removed, lit, ...(title === "" ? {} : { title }) };
    }
    case "network": {
      const nodes = items(raw["nodes"], NETWORK_NODES_MAX).flatMap((node) => {
        const base = iconItem(node);
        if (base === undefined) return [];
        const group = intIn(node["group"], NETWORK_GROUP_MAX);
        return [{ ...base, ...(group === undefined ? {} : { group }) }];
      });
      const flows = items(raw["flows"], NETWORK_FLOWS_MAX).flatMap((flow) => {
        const from = intIn(flow["from"], nodes.length - 1);
        const to = intIn(flow["to"], nodes.length - 1);
        if (from === undefined || to === undefined || from === to) return [];
        const label = clip(str(flow["label"]), FLOW_LABEL_MAX);
        const kind = FLOW_KINDS.find((k) => k === flow["kind"]);
        return [
          {
            from,
            to,
            ...(label === "" ? {} : { label }),
            ...(kind === undefined ? {} : { kind }),
          },
        ];
      });
      return {
        component,
        lineIds,
        nodes,
        flows,
        ...(raw["reject"] === true ? { reject: true } : {}),
        ...(raw["merge"] === true ? { merge: true } : {}),
      };
    }
    case "mechanism": {
      const actors = items(raw["actors"], MECH_ACTORS_MAX * 2).map((actor) => {
        const group = intIn(actor["group"], NETWORK_GROUP_MAX);
        return {
          id: str(actor["id"]).trim(),
          icon: resolveIconName(str(actor["icon"])),
          label: clip(str(actor["label"]), ACTOR_LABEL_MAX),
          ...(group === undefined ? {} : { group }),
        };
      });
      const steps = items(raw["steps"], MECH_STEPS_MAX * 2).map((step) => {
        const id = (key: string): string | undefined => {
          const value = str(step[key]).trim();
          return value === "" ? undefined : value;
        };
        const targets = (
          Array.isArray(step["targets"])
            ? step["targets"].map(str)
            : str(step["targets"]).split(/[,、\s]+/)
        )
          .map((t) => t.trim())
          .filter((t) => t !== "");
        const item = clip(str(step["item"]), ITEM_LABEL_MAX);
        const verb = MECH_VERBS.find((v) => v === step["verb"]);
        const from = id("from");
        const to = id("to");
        return {
          // 語彙にない動きは、そのまま渡して、検証で断る
          verb: verb ?? str(step["verb"]),
          ...(from === undefined ? {} : { from }),
          ...(to === undefined ? {} : { to }),
          ...(targets.length === 0 ? {} : { targets }),
          ...(item === "" ? {} : { item }),
          lineId: id("lineId") ?? lineIds[0]!,
        };
      });
      return { component, lineIds, actors, steps };
    }
    case "counter": {
      const chips = (Array.isArray(raw["chips"]) ? raw["chips"] : [])
        .filter((chip): chip is string => typeof chip === "string")
        .map((chip) => clip(chip, LABEL_MAX))
        .filter((chip) => chip !== "")
        .slice(0, COUNTER_CHIPS_MAX);
      return {
        component,
        lineIds,
        value: raw["value"],
        unit: clip(str(raw["unit"]), LABEL_MAX),
        chips,
      };
    }
    case "outro":
      return { component, lineIds, question: clip(str(raw["question"]), QUESTION_MAX) };
    case "versus": {
      const side = (value: unknown) => (isObject(value) ? iconItem(value) : undefined);
      const rows = items(raw["rows"], VERSUS_ROWS_MAX).flatMap((row) => {
        const label = clip(str(row["label"]), VERSUS_ROW_LABEL_MAX);
        const left = clip(str(row["left"]), VERSUS_CELL_MAX);
        const right = clip(str(row["right"]), VERSUS_CELL_MAX);
        if (label === "" || left === "" || right === "") return [];
        const win = row["win"] === "left" || row["win"] === "right" ? row["win"] : undefined;
        return [{ label, left, right, ...(win === undefined ? {} : { win }) }];
      });
      return { component, lineIds, left: side(raw["left"]), right: side(raw["right"]), rows };
    }
    case "procedure": {
      const stages = items(raw["stages"], PROCEDURE_STAGES_MAX).flatMap((i) => iconItem(i) ?? []);
      return { component, lineIds, stages };
    }
    case "chart": {
      const bars = items(raw["bars"], CHART_BARS_MAX).flatMap((bar) => {
        const label = clip(str(bar["label"]), CHART_LABEL_MAX);
        const value = bar["value"];
        if (label === "" || typeof value !== "number" || !Number.isFinite(value) || value < 0)
          return [];
        return [{ label, value }];
      });
      const better =
        raw["better"] === "high" || raw["better"] === "low" ? raw["better"] : undefined;
      return {
        component,
        lineIds,
        bars,
        unit: clip(str(raw["unit"]), LABEL_MAX),
        ...(better === undefined ? {} : { better }),
      };
    }
    case "snippet": {
      const lines = (Array.isArray(raw["lines"]) ? raw["lines"] : [])
        .filter((line): line is string => typeof line === "string")
        .map((line) => [...line.replace(/\s+$/u, "")].slice(0, SNIPPET_LINE_MAX).join(""))
        .filter((line) => line.trim() !== "")
        .slice(0, SNIPPET_LINES_MAX);
      const marks = [
        ...new Set(
          (Array.isArray(raw["marks"]) ? raw["marks"] : []).flatMap((m) => {
            const i = intIn(m, lines.length - 1);
            return i === undefined ? [] : [i];
          }),
        ),
      ].slice(0, SNIPPET_MARKS_MAX);
      const lang = clip(str(raw["lang"]), SNIPPET_LANG_MAX);
      return {
        component,
        lineIds,
        lines,
        ...(lang === "" ? {} : { lang }),
        ...(marks.length === 0 ? {} : { marks }),
      };
    }
    case "stack": {
      const layers = items(raw["layers"], STACK_LAYERS_MAX).flatMap((i) => iconItem(i) ?? []);
      const focus = intIn(raw["focus"], layers.length - 1);
      return { component, lineIds, layers, ...(focus === undefined ? {} : { focus }) };
    }
    case "timeline": {
      const points = items(raw["points"], TIMELINE_POINTS_MAX).flatMap((point) => {
        const when = clip(str(point["when"]), TIMELINE_WHEN_MAX);
        const label = clip(str(point["label"]), LABEL_MAX);
        return when === "" || label === "" ? [] : [{ when, label }];
      });
      return { component, lineIds, points };
    }
    case "beforeafter": {
      const rows = items(raw["rows"], BEFORE_AFTER_ROWS_MAX).flatMap((row) => {
        const label = clip(str(row["label"]), BEFORE_AFTER_LABEL_MAX);
        const before = clip(str(row["before"]), BEFORE_AFTER_CELL_MAX);
        const after = clip(str(row["after"]), BEFORE_AFTER_CELL_MAX);
        return label === "" || before === "" || after === "" ? [] : [{ label, before, after }];
      });
      const title = clip(str(raw["title"]), BROWSER_TITLE_MAX);
      return { component, lineIds, rows, ...(title === "" ? {} : { title }) };
    }
    case "benefits": {
      const benefits = items(raw["benefits"], BENEFITS_MAX).flatMap((item) => {
        const head = clip(str(item["head"]), BENEFIT_HEAD_MAX);
        const text = clip(str(item["text"]), BENEFIT_TEXT_MAX);
        if (head === "" || text === "") return [];
        const rawStat = isObject(item["stat"]) ? item["stat"] : undefined;
        const unit = rawStat === undefined ? "" : clip(str(rawStat["unit"]), LABEL_MAX);
        const value = rawStat?.["value"];
        const stat =
          rawStat === undefined ||
          unit === "" ||
          typeof value !== "number" ||
          !Number.isFinite(value)
            ? undefined
            : { value, unit, ...(rawStat["approx"] === true ? { approx: true } : {}) };
        return [
          {
            icon: resolveIconName(str(item["icon"])),
            head,
            text,
            ...(stat === undefined ? {} : { stat }),
          },
        ];
      });
      return { component, lineIds, benefits };
    }
    case "browser": {
      const tiles = items(raw["tiles"], BROWSER_ITEMS_MAX).flatMap((tile) => {
        const label = clip(str(tile["label"]), BROWSER_LABEL_MAX);
        return label === "" ? [] : [{ icon: resolveIconName(str(tile["icon"])), label }];
      });
      const title = clip(str(raw["title"]), BROWSER_TITLE_MAX);
      return {
        component,
        lineIds,
        url: clip(str(raw["url"]), BROWSER_URL_MAX),
        ...(title === "" ? {} : { title }),
        tiles,
      };
    }
    case "warning": {
      const alerts = items(raw["alerts"], WARNING_ALERTS_MAX).flatMap((alert) => {
        const label = clip(str(alert["label"]), WARNING_LABEL_MAX);
        if (label === "") return [];
        const icon = str(alert["icon"]).trim();
        return [{ ...(icon === "" ? {} : { icon: resolveIconName(icon) }), label }];
      });
      const title = clip(str(raw["title"]), WARNING_TITLE_MAX);
      return { component, lineIds, alerts, ...(title === "" ? {} : { title }) };
    }
    case "points": {
      const list = (Array.isArray(raw["items"]) ? raw["items"] : [])
        .filter((item): item is string => typeof item === "string")
        .map((item) => clip(item, POINT_MAX))
        .filter((item) => item !== "")
        .slice(0, POINTS_MAX);
      return { component, lineIds, items: list };
    }
    default:
      return undefined;
  }
}

/**
 * 仕組みの図が使えないときの、予備のつながり (`network`)。登場するものを節点に、手順の運びを流れにする。
 * 節点が 2 個に満たない・流れが作れないときは無し (呼ぶ側が要点にする)。
 */
function networkFromMechanism(
  actors: readonly MechanismActor[],
  steps: readonly MechanismStep[],
): { component: "network"; nodes: unknown[]; flows: unknown[]; merge?: true } | undefined {
  const unique = new Map<string, MechanismActor>();
  for (const actor of actors) if (!unique.has(actor.id)) unique.set(actor.id, actor);
  const list = [...unique.values()].slice(0, NETWORK_NODES_MAX);
  if (list.length < NETWORK_NODES_MIN) return undefined;
  // 手順にいちばん出るものを中央にする
  const uses = (id: string): number => steps.filter((step) => stepActors(step).includes(id)).length;
  const center = list.reduce((best, actor) => (uses(actor.id) > uses(best.id) ? actor : best));
  const nodes = [center, ...list.filter((actor) => actor !== center)];
  const index = new Map(nodes.map((actor, i) => [actor.id, i]));
  const flows: { from: number; to: number; label?: string; kind: string }[] = [];
  const add = (from: string | undefined, to: string | undefined, step: MechanismStep): void => {
    const a = from === undefined ? undefined : index.get(from);
    const b = to === undefined ? undefined : index.get(to);
    if (a === undefined || b === undefined || a === b) return;
    if (flows.some((flow) => flow.from === a && flow.to === b)) return;
    const kind =
      step.verb === "transform"
        ? "model"
        : step.verb === "reject"
          ? "alert"
          : step.verb === "gather" || step.verb === "merge"
            ? "result"
            : "data";
    flows.push({ from: a, to: b, ...(step.item === undefined ? {} : { label: step.item }), kind });
  };
  for (const step of steps) {
    if (step.verb === "gather" || step.verb === "merge") {
      for (const target of step.targets ?? []) add(target, step.to, step);
    } else if (step.verb === "broadcast" || step.verb === "split") {
      for (const target of step.targets ?? []) add(step.from, target, step);
    } else {
      add(step.from, step.to, step);
    }
  }
  if (flows.length === 0) return undefined;
  return {
    component: "network",
    nodes: nodes.map((actor) => ({
      icon: actor.icon,
      label: clip(actor.label, LABEL_MAX),
      ...(actor.group === undefined ? {} : { group: actor.group }),
    })),
    flows: flows.slice(0, NETWORK_FLOWS_MAX),
    ...(steps.some((step) => step.verb === "merge") ? { merge: true as const } : {}),
  };
}

export interface NormalizedScenes {
  value: unknown;
  /** 直した・要点に替えた場面の警告 */
  warnings: string[];
}

/**
 * 台本の JSON (検証の前) の `shorts.scenes` を、使える形にする。
 * - 1 文 = 1 場面の古い形 (`lineId`) は、`lineIds` の 1 つとして読む。
 * - Shorts のセリフにない・重なった・語りの順に続かない `lineIds` は外す (使えるセリフがなければ場面ごと外す)。
 * - ラベルの字数・個数を上限に収め、一覧にないアイコンは予備のアイコンにし、範囲外の流れは外す。
 * - それでも型の決まりを満たさない場面は、そのセリフから作った要点 (`points`) にする。
 * 検証には落とさず、警告を返す。
 */
export function normalizeScenes(
  raw: unknown,
  options: { captionChars?: number } = {},
): NormalizedScenes {
  const captionChars = options.captionChars ?? CAPTION_CHARS_DEFAULT;
  const warnings: string[] = [];
  if (!isObject(raw) || !isObject(raw["shorts"])) return { value: raw, warnings };
  const shorts = raw["shorts"];
  if (!Array.isArray(shorts["scenes"])) {
    if (shorts["scenes"] === undefined) return { value: raw, warnings };
    warnings.push("shorts.scenes: 配列ではないので外しました");
    const rest = Object.fromEntries(Object.entries(shorts).filter(([key]) => key !== "scenes"));
    return { value: { ...raw, shorts: rest }, warnings };
  }

  // Shorts で読むセリフの id と本文
  const texts = new Map<string, { text: string; heading?: string }>();
  const addLine = (line: unknown, heading?: string) => {
    if (isObject(line) && typeof line["id"] === "string") {
      texts.set(line["id"], {
        text: str(line["text"]),
        ...(heading === undefined ? {} : { heading }),
      });
    }
  };
  addLine(shorts["hook"]);
  addLine(shorts["outro"]);
  const chosen = new Set(Array.isArray(shorts["sectionIds"]) ? shorts["sectionIds"] : []);
  for (const section of Array.isArray(raw["sections"]) ? raw["sections"] : []) {
    if (!isObject(section) || !chosen.has(section["id"])) continue;
    const heading = typeof section["heading"] === "string" ? section["heading"] : undefined;
    for (const line of Array.isArray(section["lines"]) ? section["lines"] : [])
      addLine(line, heading);
  }

  const order = shortsLineOrder(raw, shorts);
  const position = new Map(order.map((id, i) => [id, i]));
  const seen = new Set<string>();
  const scenes: unknown[] = [];
  let warningsUsed = 0;
  (shorts["scenes"] as unknown[]).forEach((rawScene, index) => {
    const at = `shorts.scenes.${index}`;
    // 1 文 = 1 場面の古い形 (`lineId`) は、`lineIds` の 1 つにして読む
    const scene = upgradeScene(rawScene);
    if (!isObject(scene) || !Array.isArray(scene["lineIds"])) {
      warnings.push(`${at}: lineIds がないので外しました`);
      return;
    }
    // 使えるセリフ: Shorts のセリフにあり、前の場面に入っておらず、語りの順に続くもの (上限まで)
    const lineIds: string[] = [];
    for (const id of scene["lineIds"] as unknown[]) {
      if (typeof id !== "string" || !position.has(id)) {
        warnings.push(`${at}: Shorts のセリフにない lineIds (${String(id)}) を外しました`);
        continue;
      }
      if (seen.has(id) || lineIds.includes(id)) {
        warnings.push(`${at}: lineIds (${id}) が別の場面と重なっているので外しました`);
        continue;
      }
      const prev = lineIds[lineIds.length - 1];
      if (prev !== undefined && position.get(id) !== position.get(prev)! + 1) {
        warnings.push(`${at}: lineIds (${id}) が語りの順に続かないので、ここまでにしました`);
        break;
      }
      if (lineIds.length >= SCENE_LINES_MAX) {
        warnings.push(
          `${at}: 1 つの場面にまたがれる文は ${SCENE_LINES_MAX} 個までなので、ここまでにしました`,
        );
        break;
      }
      lineIds.push(id);
    }
    if (lineIds.length === 0) {
      warnings.push(`${at}: 使えるセリフがないので外しました`);
      return;
    }
    for (const id of lineIds) seen.add(id);
    const lineTexts = lineIds.map((id) => texts.get(id)!);
    const text = lineTexts.map((line) => line.text).join("");
    const heading = lineTexts[0]!.heading;
    // テロップ: 文ごと。検査に通らなければ、語りの文から機械的に作る
    const rawCaptions = Array.isArray(scene["captions"]) ? (scene["captions"] as unknown[]) : [];
    const captions = lineTexts.map((line, k) => {
      const entry = isObject(rawCaptions[k]) ? rawCaptions[k] : {};
      const given = str(entry["caption"]);
      const cleaned = cleanCaption(given, line.text, captionChars);
      if (cleaned === undefined) {
        warnings.push(
          `${at}: ${lineIds[k]} のテロップ${given === "" ? "がない" : "が決まりを満たさない"}ので、語りの文から作りました`,
        );
      }
      const caption = cleaned ?? fallbackCaption(line.text, captionChars);
      const highlights = cleanHighlights(
        caption,
        Array.isArray(entry["highlights"])
          ? (entry["highlights"] as unknown[]).filter((w): w is string => typeof w === "string")
          : [],
      );
      return { caption, ...(highlights.length === 0 ? {} : { highlights }) };
    });
    const extra = { captions };
    const repaired = repairScene(scene, lineIds);
    if (repaired !== undefined) Object.assign(repaired as Json, extra);
    // メリットの数は、数字の場面と同じに、語りに出る数と照らす。合わない数は、項目から外す (項目は残す)
    if (repaired !== undefined && (repaired as Json)["component"] === "benefits") {
      const list = (repaired as { benefits: { head: string; stat?: BenefitStat }[] }).benefits;
      for (const item of list) {
        if (item.stat === undefined) continue;
        const problem = counterProblem(
          { value: item.stat.value, unit: item.stat.unit, chips: [item.head] },
          text,
        );
        if (problem === undefined) continue;
        warnings.push(
          `${at}: メリット「${item.head}」の数 (${item.stat.value}): ${problem}ので、数を外しました`,
        );
        delete item.stat;
      }
    }
    let reason = `場面 (${JSON.stringify(scene["component"])}) の決まりを満たさない`;
    if (repaired !== undefined && Scene.safeParse(repaired).success) {
      const counter = repaired as Json;
      const isChart = counter["component"] === "chart";
      const isWarning = counter["component"] === "warning";
      const problem = isWarning
        ? warningProblem(text, warningsUsed)
        : isChart
          ? chartProblem(
              {
                bars: counter["bars"] as { label: string; value: number }[],
                unit: counter["unit"] as string,
              },
              text,
            )
          : counter["component"] === "counter"
            ? counterProblem(
                {
                  value: counter["value"] as number,
                  unit: counter["unit"] as string,
                  chips: counter["chips"] as string[],
                },
                text,
              )
            : undefined;
      if (problem === undefined) {
        if (isWarning) warningsUsed++;
        scenes.push(repaired);
        return;
      }
      reason = isWarning
        ? `警告: ${problem}`
        : isChart
          ? `グラフ: ${problem}`
          : `数字の場面 (${String(counter["value"])}): ${problem}`;
    }
    warnings.push(`${at}: ${reason}ので、要点に替えました`);
    scenes.push({
      component: "points",
      lineIds,
      items: pointsFromText(text, heading),
      ...extra,
    });
  });

  // 仕組みの図: 続く文をまとめて確かめ、図にできないまとまりは、つながり (なければ要点) に替える
  const parsed = new Map<string, Scene>();
  for (const scene of scenes) {
    const result = Scene.safeParse(scene);
    if (result.success) parsed.set(result.data.lineIds[0]!, result.data);
  }
  const sceneIndex = (firstId: string): number =>
    scenes.findIndex(
      (s) => isObject(s) && Array.isArray(s["lineIds"]) && s["lineIds"][0] === firstId,
    );
  const captionsOf = (original: Json): Json =>
    Array.isArray(original["captions"]) ? { captions: original["captions"] } : {};
  const textOf = (ids: readonly string[]): string =>
    ids.map((id) => texts.get(id)?.text ?? "").join("");
  // 続きの場面で、ものも、その文で動く手順もないものは、動きの無い図になるので要点に替える
  const stepped = new Set<string>();
  for (const scene of parsed.values()) {
    if (scene.component === "mechanism") for (const step of scene.steps) stepped.add(step.lineId);
  }
  for (const [firstId, scene] of [...parsed]) {
    if (scene.component !== "mechanism" || scene.actors.length > 0) continue;
    if (scene.lineIds.some((id) => stepped.has(id))) continue;
    const at = sceneIndex(firstId);
    if (at < 0) continue;
    const original = scenes[at] as Json;
    scenes[at] = {
      component: "points",
      lineIds: scene.lineIds,
      items: pointsFromText(textOf(scene.lineIds), texts.get(firstId)?.heading),
      ...captionsOf(original),
    };
    parsed.delete(firstId);
    warnings.push(
      `shorts.scenes (${scene.lineIds.join("・")}): 仕組みの図に動きがない場面なので、要点に替えました`,
    );
  }
  for (const run of resolveMechanisms(order, scenesByLine([...parsed.values()])).failed) {
    const members = run.lineIds.filter((id) => parsed.has(id));
    const fallback = members.map((firstId, i) => {
      const at = sceneIndex(firstId);
      const original = scenes[at] as Json;
      const ids = original["lineIds"] as string[];
      const extra = captionsOf(original);
      const network = i === 0 ? networkFromMechanism(run.actors, run.steps) : undefined;
      const candidate = network === undefined ? undefined : { ...network, lineIds: ids, ...extra };
      const replaced =
        candidate !== undefined && Scene.safeParse(candidate).success
          ? candidate
          : {
              component: "points",
              lineIds: ids,
              items: pointsFromText(textOf(ids), texts.get(firstId)?.heading),
              ...extra,
            };
      scenes[at] = replaced;
      return replaced.component;
    });
    warnings.push(
      `shorts.scenes (${run.lineIds.join("・")}): 仕組みの図の決まりを満たさない (${run.problem}) ので、${fallback[0] === "network" ? "つながり" : "要点"}に替えました`,
    );
  }
  return { value: { ...raw, shorts: { ...shorts, scenes } }, warnings };
}

/** Shorts で読むセリフの id を、語りの順に並べる (始めの一言、選んだ節のセリフ、終わりの一言) */
function shortsLineOrder(raw: Json, shorts: Json): string[] {
  const ids: string[] = [];
  const push = (line: unknown): void => {
    if (isObject(line) && typeof line["id"] === "string") ids.push(line["id"]);
  };
  push(shorts["hook"]);
  const chosen = new Set(Array.isArray(shorts["sectionIds"]) ? shorts["sectionIds"] : []);
  for (const section of Array.isArray(raw["sections"]) ? raw["sections"] : []) {
    if (!isObject(section) || !chosen.has(section["id"])) continue;
    for (const line of Array.isArray(section["lines"]) ? section["lines"] : []) push(line);
  }
  push(shorts["outro"]);
  return ids;
}
