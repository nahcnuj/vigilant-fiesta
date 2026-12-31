<div align="center">
<h1><a href="https://www.nahcnuj.work/vigilant-fiesta/" target="_blank" rel="noopener"><img width="584" height="292" alt="Mathch-Three" src="https://github.com/user-attachments/assets/2a127bc1-f4cf-46a1-aa44-92efc5355443" title="Mathch-Three" /></a></h1>
<h2><a href="https://www.nahcnuj.work/vigilant-fiesta/" target="_blank" rel="noopener">Click Here to Play</a></h2>

Match-three game meets Mathematics!

[![Deploy Pages](https://github.com/nahcnuj/vigilant-fiesta/actions/workflows/deploy-pages.yml/badge.svg)](https://github.com/nahcnuj/vigilant-fiesta/actions/workflows/deploy-pages.yml)

[![CI](https://github.com/nahcnuj/vigilant-fiesta/actions/workflows/ci.yml/badge.svg)](https://github.com/nahcnuj/vigilant-fiesta/actions/workflows/ci.yml)
[![CodeQL](https://github.com/nahcnuj/vigilant-fiesta/actions/workflows/github-code-scanning/codeql/badge.svg)](https://github.com/nahcnuj/vigilant-fiesta/actions/workflows/github-code-scanning/codeql)
</div>

上から降ってくる数字と記号のブロックを、数式の形に並べてできた式の答えをスコアとして加算し続けるゲーム。

2013年制作のWindowsアプリケーション『[落ち物パズルゲーム](https://www.nahcnuj.work/works/2013/01_ochimono.html)』をリメイクした。

## プレイデモ

実際のゲームプレイ（`Game` の進行と `Renderer` の描画）を録画したデモです。落下するペアを移動・回転・ハードドロップしてプレイし、消去エフェクト単体ではなく盤面全体の動きを示しています。

- 空中のブロックは消えず、地面や他のブロックに接地して数式が成立したときだけ消滅アニメーション・パーティクル・スコア加算のポップアップが表示されます。
- 消去されるのは数式に使われたブロックだけです。エフェクト終了後は消滅ゴースト等が残らず、残ったブロックは重力で落下して接地します。
- 一つの演算子を中心に上下左右が同時に消える十字消去も収録しています（演算子は1回だけ消え、スコアは両式の合計になります）。

![プレイデモ（ブロックの落下・接地・数式消去・十字同時消去・重力落下）](docs/images/clear-effect.gif)

## Build

```bash
deno task build
# public/ を配信（public/index.html / public/style.css / dist/main.js）
npx serve .
```
