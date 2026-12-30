# Design Overview

[落ち物パズルゲーム](https://www.nahcnuj.work/works/2013/01_ochimono.html) の Web リメイク。  
上から降る数字・記号ブロックを「数字・記号・数字」の並びにし、計算結果をスコアにする。  
仕様の正本は [`requirements.md`](./requirements.md)。オリジナル実装は [OchimonoPuzzleGame](https://github.com/nahcnuj/OchimonoPuzzleGame)。

## High-level architecture

| 層 | 役割 |
|----|------|
| `public/index.html` + `public/style.css` | シェル（タイトル / プレイ / 結果） |
| `src/main.ts` | 画面遷移と Game + Renderer + Input の配線 |
| `src/game.ts` | ミュータブルなセッション（落下・操作・スコア） |
| `src/board.ts` / `piece.ts` / `formula.ts` | 盤・2 ブロックペア・数式検出 |
| `src/renderer/` | 描画パッケージ（公開 API は `index.ts`） |
| `src/input/` | 操作意図 → Game（デバイス非依存） |

```
src/renderer/
  index.ts       # 公開: Renderer を re-export
  renderer.ts    # Pixi Application / canvas / draw
  layout.ts      # 矩形・色相（renderer 専用）
  layout.test.ts

src/input/
  index.ts         # 公開 API + setupInput（現状はキーボード）
  action.ts        # GameAction と表示用ラベル
  controller.ts    # GameAction → Game メソッド
  source.ts        # InputSource（attach / detach）
  keyboard.ts      # キーボード実装
```

ビルド: `deno task build` → `dist/main.js`。
`deno bundle --platform browser` でブラウザ向けにバンドルする（`npm:uuid` 等が `exports.browser` を使い、Web Crypto `crypto.getRandomValues` を用いるブラウザビルドに解決されるようにし、`node:crypto` 等の Node 組み込みモジュールの import が残るのを防ぐ）。

## 画面フロー

1. **title** (`#screen-title`) — スタート
2. **playing** (`#screen-playing`) — フィールド・スコア、入力有効
3. **result** (`#screen-result`) — 最終スコア、もう一度

DOM の `data-screen` / `hidden` で E2E から観測する。

## 入力アーキテクチャ

操作はすべて **`GameAction`** に正規化する。

| GameAction | 現行キーボード | 現行タッチ | 画面上ボタン（想定） |
|------------|----------------|------------|----------------------|
| `moveLeft` | ← | 左スワイプ | 「左へ」 |
| `moveRight` | → | 右スワイプ | 「右へ」 |
| `rotateCW` | ↓ | タップ / 下スワイプ | 「回転」 |
| `hardDrop` | ↑ | 上スワイプ | 「一気に落とす」 |

```
InputSource (keyboard / on-screen buttons / …)
        │ GameAction
        ▼
ActionHandler = createGameController(game)
        │
        ▼
    Game の public API
```

現状: `main.ts` はキーボード（`createKeyboardSource`）と盤面のタッチ（`createTouchPadSource`）を接続する。

## レベルと出現分布

| レベル | 分布 | 内容 |
|--------|------|------|
| 0〜5 | `mixed` | 数字:記号 = 2:1（1/3 が数字2個、2/3 が数字＋記号のペア） |
| 6〜 | `biased` | 数字のみ、または記号のみのペア |

`mixed` では記号だけのペアを生成しないため、どのペアからも数式を作れる。

## GA4 スコア送信と整合確認

ゲームオーバー時に `game_over` イベントへ以下のカスタムディメンジョンを送信する（`src/analytics.ts`, `src/main.ts`）。
GA4 で数値パラメータはカスタム指標扱いになるため、3 項目いずれも **文字列** として送信する。
GA4 管理画面でイベントスコープのカスタムディメンジョンとして登録して利用する。`?e2e=1` では送信をスキップする。

| パラメータ | 内容 |
|------------|------|
| `score` | 最終スコア |
| `player_id` | UUIDv7（`npm:uuid` で生成し `localStorage` の `ochimono:player-id` に永続化；プレイヤーIDの代わり） |
| `play_log` | 最終スコアとの整合確認に必要十分なコンパクトなログ（100 文字以内） |

`play_log` の形式:
`v<version>|l<level>|n<clearCount>|s<clearSum>|m<maxClear>|t<ticks>|k<checksum>`

- `clearCount` / `clearSum`: `cleared` イベントの回数と `scoreDelta` 合算（正当なプレイでは `score` と一致）
- `maxClear`: 絶対値最大の単回 `scoreDelta`（符号付き）
- `ticks`: 自動落下 tick 数
- `checksum`: `playerId`・`score`・`level` 等を含む正規文字列への FNV-1a 32bit チェックサム（hex 8桁）

集計時の不正チェック（非厳密）は `src/play-record.ts` の `validateGameOverEvent(params)` を入口とする。
GA4 から取得した文字列パラメータをそのまま渡せ、`score` と `clearSum` の一致・チェックサム・基本的な妥当性を検証して `valid` と `reasons` を返す（集計処理自体は非ゴール）。
スコア類 (`score` / `clearSum` / `maxClear`) は 0.1 刻み (`tenth precision`) の値に正規化される。
`isTenthPrecision` は二進浮動小数点数のノイズを許容するため、0.1 刻みからわずかにずれた
入力（例: 0.1+0.2+0.3 の累積誤差 `0.6000000000000001`）は受け入れ、正規化後の値で
レコード化される。

`PlayRecord` は検証を通過した値のみに付与される非列挙の実行時ブランド付き凍結型であり、
`maxClear` と `clearCount`/`clearSum` の整合（`clearCount === 1` では `maxClear === clearSum`、常に `|clearSum| <= clearCount * |maxClear|`）も検証する。検証時は全フィールドを 1 回だけ読み取ってスナップショットし、チェックサム・整合検証・ブランド付与で同じ値を使う。さらに生成済みレコードをモジュール内の `WeakSet` に登録し、`encodePlayLog` はブランドシンボルの偽造・余計なプロパティ/accessor・非凍結・整合性を欠くオブジェクトを拒否する。`PlayRecordBuilder.snapshot()` も整合しない状態では `null` を返す。

## テスト配置

| 種類 | 置き場 | 対象 |
|------|--------|------|
| **Unit** | `src/**/*.test.ts` | ドメイン仕様 |
| **Integration** | `tests/integration/` | 複数モジュール |
| **E2E** | `tests/e2e/playthrough.mjs` | 開始 → ハードドロップのみ → 結果表示 |

E2E は `?e2e=1` で数字のみのペアを使い、数式消去なしで盤面が埋まりゲームオーバーまで到達できるようにする。

```bash
deno task test           # unit + integration
deno task test:e2e       # playthrough
```

## UI

- フィールド 8×10
- オーバーレイ: スコア・レベル
- アセット: 実スプライトが必要になった時点で `assets/` を追加
