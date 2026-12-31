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

## 消去エフェクト

数式が成立してブロックが消えるとき、消滅アニメーション・パーティクル・スコア加算のポップアップを表示します。

![ブロック消去エフェクトのデモ](docs/images/clear-effect.gif)

## Build

```bash
deno task build
# public/ を配信（public/index.html / public/style.css / dist/main.js）
npx serve .
```
