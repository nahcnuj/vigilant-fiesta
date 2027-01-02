# Design Overview

[落ち物パズルゲーム](https://www.nahcnuj.work/works/2013/01_ochimono.html) の
Web リメイク。\
上から降る数字・記号ブロックを「数字・記号・数字」の並びにし、計算結果をスコアにする。\
仕様の正本は [`requirements.md`](./requirements.md)。オリジナル実装は
[OchimonoPuzzleGame](https://github.com/nahcnuj/OchimonoPuzzleGame)。

## High-level architecture

| 層                                         | 役割                                           |
| ------------------------------------------ | ---------------------------------------------- |
| `public/index.html` + `public/style.css`   | シェル（タイトル / プレイ / 結果）             |
| `src/main.ts`                              | 画面遷移と Game + Renderer + Input の配線      |
| `src/game.ts`                              | ミュータブルなセッション（落下・操作・スコア） |
| `src/board.ts` / `piece.ts` / `formula.ts` | 盤・2 ブロックペア・数式検出                   |
| `src/renderer/`                            | 描画パッケージ（公開 API は `index.ts`）       |
| `src/input/`                               | 操作意図 → Game（デバイス非依存）              |

```
src/renderer/
  index.ts         # 公開: Renderer を re-export
  renderer.ts      # Pixi Application / canvas / draw / エフェクトレイヤー
  layout.ts        # 矩形・色相（renderer 専用）
  fill.ts          # 色相 → RGB / CSS 色
  labels.ts        # テキストプール
  pixi-surface.ts  # Pixi サーフェスへの typed アクセス
  effects.ts       # 消去エフェクトの純粋ロジック（生成・進行・整形）
  effects-view.ts  # PIXI.Graphics / テキストプールによる描画
  *.test.ts

src/input/
  index.ts         # 公開 API + setupInput（現状はキーボード）
  action.ts        # GameAction と表示用ラベル
  controller.ts    # GameAction → Game メソッド
  source.ts        # InputSource（attach / detach）
  keyboard.ts      # キーボード実装
```

消去演出: `Game` は着地・重力適用後に数式を解決し、`cleared` イベントへ
消去セルの座標とブロック（`cells`）および厳密なスコア差分（`scoreRational`）を渡す。
`src/main.ts` が `Renderer.triggerClearEffect` と HUD のスコアポップを発火し、
`effects.ts` の状態を `effects-view.ts` と専用レイヤーが毎フレーム描画する
（寿命切れで破棄し、ゲーム開始・終了時は `clearEffects` で掃除する）。

ビルド: `deno task build` → `dist/main.js`。 `deno bundle --platform browser`
でブラウザ向けにバンドルする（`npm:uuid` 等が `exports.browser` を使い、Web
Crypto `crypto.getRandomValues`
を用いるブラウザビルドに解決されるようにし、`node:crypto` 等の Node
組み込みモジュールの import が残るのを防ぐ）。

## 画面フロー

1. **title** (`#screen-title`) — スタート
2. **playing** (`#screen-playing`) — フィールド・スコア、入力有効
3. **result** (`#screen-result`) — 最終スコア、もう一度

DOM の `data-screen` / `hidden` で E2E から観測する。

## 入力アーキテクチャ

操作はすべて **`GameAction`** に正規化する。

| GameAction  | 現行キーボード | 現行タッチ          | 画面上ボタン（想定） |
| ----------- | -------------- | ------------------- | -------------------- |
| `moveLeft`  | ←              | 左スワイプ          | 「左へ」             |
| `moveRight` | →              | 右スワイプ          | 「右へ」             |
| `rotateCW`  | ↓              | タップ / 下スワイプ | 「回転」             |
| `hardDrop`  | ↑              | 上スワイプ          | 「一気に落とす」     |

```
InputSource (keyboard / on-screen buttons / …)
        │ GameAction
        ▼
ActionHandler = createGameController(game)
        │
        ▼
    Game の public API
```

現状: `main.ts`
はキーボード（`createKeyboardSource`）と盤面のタッチ（`createTouchPadSource`）を接続する。

## レベルと出現分布

| レベル | 分布     | 内容                                                     |
| ------ | -------- | -------------------------------------------------------- |
| 0〜5   | `mixed`  | 数字:記号 = 2:1（1/3 が数字2個、2/3 が数字＋記号のペア） |
| 6〜    | `biased` | 数字のみ、または記号のみのペア                           |

`mixed` では記号だけのペアを生成しないため、どのペアからも数式を作れる。

### ルール改定の週次反映

`src/level-design.ts` の `RULE_SCHEDULE` で、ルール設計（`LevelDesign` 配列）を
`effectiveFrom`（JST の暦日
`YYYY-MM-DD`、日曜始まりの週の開始日）付きでスケジュールする。ゲーム開始時に
`now`（JST）から有効なエントリを選び、そのプレイ中は固定する（途中の週切り替えで中断されない）。これによりリリースのタイミングに依らず、次週から新ルールを適用できる（デプロイは事前に済ませ、反映は
`effectiveFrom` で制御）。

## GA4 スコア送信と整合確認

ゲームオーバー時に `game_over`
イベントへ以下のカスタムディメンジョンを送信する（`src/analytics.ts`,
`src/main.ts`）。 GA4 で数値パラメータはカスタム指標扱いになるため、
各項目はいずれも **文字列** として送信する。 GA4
管理画面でイベントスコープのカスタムディメンジョンとして登録して利用する。`?e2e=1`
では送信をスキップする。

GA4 で `player_name` を参照するには、オーナーが GA4 管理画面（「管理」→「データ表示」→
「カスタム定義」→「カスタムディメンジョンを作成」）で `game_over` イベントの
イベントスコープのカスタムディメンジョンとして `player_name` を登録する必要がある
（`score` / `player_id` / `play_log` と同じスコープ）。未登録でもイベント送信自体は
行われ、`player_name` が GA4 レポートや Data API に表示されないだけである。
ランキング集計 (`scripts/fetch-ranking.ts`) は `player_name` を参照しないため、
登録前でも従来どおり動作する。

| パラメータ    | 内容                                                                                                   |
| ------------- | ------------------------------------------------------------------------------------------------------ |
| `score`       | 最終スコア                                                                                             |
| `player_id`   | UUIDv7 のみ（`npm:uuid` で生成し `localStorage` の `ochimono:player-id` に永続化；プレイヤーIDの代わり） |
| `play_log`    | 最終スコアとの整合確認に必要十分なコンパクトなログ（100 文字以内）                                     |
| `player_name` | プレイヤー名（`normalizePlayerName` で NUL/制御文字を除去し最大 24 文字；匿名時は送信しない）          |

GA4 では NUL 文字 (`\u0000`) を含むイベントパラメータの NUL 以降が保持されないため、
`localStorage` の `${UUIDv7}\u0000${プレイヤー名}` をそのまま `player_id`
に送っても名前は届かない。また `play_log` のチェックサム検証は `player_id`
が純粋な UUIDv7 であることを前提とする。そのため `player_id` は UUIDv7
のみとし、プレイヤー名は別パラメータ `player_name` として送信する。

`play_log` の形式:
`v<version>|l<level>|n<clearCount>|s<clearSum>|m<maxClear>|t<ticks>|d<startedAtMs>|k<checksum>`

- `clearCount` / `clearSum`: `cleared` イベントの回数と `scoreDelta`
  合算（正当なプレイでは `score` と一致）
- `maxClear`: 絶対値最大の単回 `scoreDelta`（符号付き）
- `ticks`: 自動落下 tick 数
- `startedAtMs`: プレイ開始時刻（epoch
  ms）。日付をまたいで終わったプレイも開始週のランキングへ集計するために使う。
- `checksum`: `playerId`・`score`・`level`・`startedAtMs` 等を含む正規文字列への
  FNV-1a 32bit チェックサム（hex 8桁）。現行バージョン（`PLAY_RECORD_VERSION`）の
  ログのみを有効とし、バージョン不一致や `startedAtMs` を欠くログは検証で除外する。

集計時の不正チェック（非厳密）は `src/play-record.ts` の
`validateGameOverEvent(params)` を入口とする。 GA4
から取得した文字列パラメータをそのまま渡せ、`score` と `clearSum`
の一致・チェックサム・基本的な妥当性を検証して `valid` と `reasons`
を返す（集計処理自体は非ゴール）。 `PlayRecord`
は検証を通過した値のみに付与される非列挙の実行時ブランド付き凍結型であり、`maxClear`
と `clearCount`/`clearSum` の整合（`clearCount === 1` では
`maxClear === clearSum`、常に
`|clearSum| <= clearCount * |maxClear|`）も検証する。検証時は全フィールドを 1
回だけ読み取ってスナップショットし、チェックサム・整合検証・ブランド付与で同じ値を使う。さらに生成済みレコードをモジュール内の
`WeakSet` に登録し、`encodePlayLog`
はブランドシンボルの偽造・余計なプロパティ/accessor・非凍結・整合性を欠くオブジェクトを拒否する。`PlayRecordBuilder.snapshot()`
も整合しない状態では `null` を返す。

### ランキング集計とデプロイ

`scripts/fetch-ranking.ts`（`deno task ranking`）が GA4 Data API v1beta の
`runReport` を標準 `fetch` で呼び（`limit: 10000`
のオフセットページネーション対応）、`validateGameOverEvent` を通過した
`game_over` イベントのみから日曜始まりの週ごと（直近 4
週分、当日を含む直近の週から順）に `player_id`
ごとの最高スコアを集計し、各週上位 50 件を
`public/ranking.json`（`{ updatedAt, timezone, weeks: [{ start, end, ranking }] }`）に書き出す。各エントリは
`rank` / `playerId` / `score` / `level` / `playedAt`（`play_log` の `startedAtMs` を
`Asia/Tokyo` で表示した `YYYY/MM/DD HH:mm:ss`）を持つ。日付・表示用の `start` /
`end` は `Asia/Tokyo` 基準の `YYYY/MM/DD HH:mm:ss`（例: 2026/12/30 の週は
`2026/12/27 00:00:00` 〜 `2027/01/02 23:59:59`）。GA4 への問い合わせ範囲は直近 4
週の開始日〜当日までとし、週ごとの集計は `play_log` の `startedAtMs` で振り分ける。生成物は `.gitignore`
対象。並び順はスコア降順・`playedAt`
昇順（同点は古いほうが上）・レベル降順・`playerId`
のコード単位昇順で決定的に決まる。proto3 JSON で空文字の `DimensionValue.value`
や `rows`・`dimensionValues`
が省略されても例外にせず、欠落行は検証で除外し、`rows` 省略時は各週
`ranking: []` の正常な JSON を出力する。

`.github/workflows/deploy-pages.yml` は 10 分ごとの `schedule`
でも起動し、`google-github-actions/auth@v2` が `github-pages` Environment
secrets の `WIF_PROVIDER` / `WIF_SERVICE_ACCOUNT` から read-only の
`access_token` を発行する。`GA4_PROPERTY_ID` と発行済みトークンを env
で渡し、`Stage site` より前にランキングを生成して Pages
へ同梱する。ランキングの表示は非ゴール。

## テスト配置

| 種類            | 置き場                                  | 対象                                 |
| --------------- | --------------------------------------- | ------------------------------------ |
| **Unit**        | `src/**/*.test.ts`, `scripts/*.test.ts` | ドメイン仕様・ランキング集計         |
| **Integration** | `tests/integration/`                    | 複数モジュール連携                   |
| **E2E**         | `tests/e2e/playthrough.mjs`             | 開始 → ハードドロップのみ → 結果表示 |

GitHub Actions の設定ファイル（`.github/workflows/*.yml`）は自前でテストせず、CI
の `actionlint` ジョブで検証する。

E2E は `?e2e=1`
で数字のみのペアを使い、数式消去なしで盤面が埋まりゲームオーバーまで到達できるようにする。

```bash
deno task test           # unit + integration
deno task test:e2e       # playthrough
```

## UI

- フィールド 8×10
- オーバーレイ: スコア・レベル
- アセット: 実スプライトが必要になった時点で `assets/` を追加
