import { Game, type GameOptions } from "./game.ts";
import { Renderer } from "./renderer/index.ts";
import type { GameAction } from "./input/action.ts";
import { createGameController } from "./input/controller.ts";
import { createKeyboardSource } from "./input/keyboard.ts";
import { createTouchPadSource } from "./input/touch.ts";
import { attachSources } from "./input/source.ts";
import { isFirstPlay, isTouchDevice, OperationGuide } from "./guide.ts";
import { blockHue, blockLabel, nextPreview } from "./renderer/layout.ts";
import { blockFillCss } from "./renderer/fill.ts";
import { audio } from "./audio.ts";
import { isE2e } from "./e2e.ts";
import { createAdWaiter, requestAdsIn } from "./ads.ts";
import {
  sendGameOverEvent,
  sendPlayEvent,
  sendTutorialCompletedEvent,
  sendTutorialEvent,
  sendXEvent,
} from "./analytics.ts";
import {
  addHighScore,
  displayPlayerName,
  encodePlayLog,
  getOrCreatePlayerIdentity,
  loadHighScores,
  PlayRecordBuilder,
  setStoredPlayerName,
  type HighScoreEntry,
} from "./play-record.ts";
import { getWeekWindowContaining } from "../scripts/fetch-ranking.ts";
import { initControlsCarousel } from "./controls-carousel.ts";
import { renderShareButtons } from "./social-share.ts";
import { Rational } from "./rational.ts";
import { type Block, num, op } from "./piece.ts";
import { advanceDrop, dropIntervalMs } from "./loop.ts";

const WIDTH = 8;
const HEIGHT = 10;

const DEFAULT_PAGE_TITLE = "Mathch-Three";

type ScreenId = "title" | "playing";

const screens = {
  title: document.getElementById("screen-title")!,
  playing: document.getElementById("screen-playing")!,
};

const scoreEl = document.getElementById("score")!;
const levelEl = document.getElementById("level")!;
const resultScoreEl = document.getElementById("result-score")!;
const resultBoardImg = document.getElementById("result-board") as
  | HTMLImageElement
  | null;
const resultOverlay = document.getElementById("result-overlay")!;
const playerNameTitleInput = document.getElementById("player-name-title") as HTMLInputElement | null;
const highscoreListEl = document.getElementById("highscore-list");
const highscoreSelfEl = document.getElementById("highscore-self");
const rankingSeasonEl = document.getElementById("ranking-season");
const rankingAdOverlay = document.getElementById("ranking-ad-overlay");
const rankingAdClose = document.getElementById("ranking-ad-close") as HTMLButtonElement | null;
const nextPivotEl = document.getElementById("next-pivot")!;
const nextSecondaryEl = document.getElementById("next-secondary")!;
const btnStart = document.getElementById("btn-start")!;
const btnRetry = document.getElementById("btn-retry") as HTMLButtonElement;
const adTitle = document.getElementById("ad-title");
const adResult = document.getElementById("ad-result");
const adSideLeft = document.getElementById("ad-side-left");
const adSideRight = document.getElementById("ad-side-right");

const adWaiter = createAdWaiter();

let game: Game | null = null;
let renderer: Renderer | null = null;
let detachInput: (() => void) | null = null;
let tickerFn: (() => void) | null = null;
let dropAccMs = 0;
let playRecord: PlayRecordBuilder | null = null;
const playerIdentity = getOrCreatePlayerIdentity();
const playerId = playerIdentity.id;
let playerName = playerIdentity.name;
let playEnded = false;
let fitRaf = 0;

function ensureRenderer(): Renderer {
  if (!renderer) {
    renderer = new Renderer(WIDTH, HEIGHT);
    renderer.attachTo("game-container");
  }
  return renderer;
}

function getAppContentWidth(): number {
  const app = document.getElementById("app");
  const bodyStyles = getComputedStyle(document.body);
  const padX = (parseFloat(bodyStyles.paddingLeft) || 0) +
    (parseFloat(bodyStyles.paddingRight) || 0);
  const viewportW = Math.max(240, globalThis.innerWidth - padX);
  const appW = app?.clientWidth ?? 0;
  return appW > 0 ? Math.min(viewportW, appW) : viewportW;
}

function getViewportHeight(): number {
  return globalThis.visualViewport?.height ?? globalThis.innerHeight;
}

function fitGameToViewport(): void {
  const content = document.getElementById("game-content");
  const app = document.getElementById("app");
  if (!content || !app) {
    return;
  }

  // Reset scaling to measure natural layout.
  content.style.transform = "";
  app.style.minHeight = "";

  const footer = document.getElementById("site-footer");
  const vh = getViewportHeight();
  const bodyStyles = getComputedStyle(document.body);
  const padBottom = parseFloat(bodyStyles.paddingBottom) || 0;
  const footerRect = footer && !footer.hidden
    ? footer.getBoundingClientRect()
    : null;
  const footerH = footerRect ? footerRect.height : 0;
  // Fixed positioning follows window.innerHeight, which can briefly differ from
  // visualViewport.height on mobile. Derive the footer top in vh coordinates so
  // the clearance holds once the mobile viewport settles.
  const footerInset = footerRect
    ? Math.max(0, globalThis.innerHeight - footerRect.bottom)
    : 0;
  const footerTop = footerRect ? vh - footerInset - footerH : vh;
  const footerReserve = footerH > 0 ? footerH + 16 : 8;
  const availW = getAppContentWidth();

  // Fit the board at its natural size before measuring, so both title and
  // playing layouts use the same baseline and don't jump on first start.
  if (renderer) {
    renderer.fit(320, 400);
  }

  const rect = content.getBoundingClientRect();
  const appRect = app.getBoundingClientRect();
  // #game-content is clamped by max-width:100%, but the result card can still
  // overflow it on very narrow phones (the 300px ad needs 316px minimum plus
  // card padding). Measure scrollWidth too so the fitter scales the real width
  // instead of letting the layout viewport expand and zoom the whole page out.
  const naturalW = Math.max(rect.width, content.offsetWidth, content.scrollWidth) || availW;
  const naturalH = rect.height || content.offsetHeight || 1;
  const baseTop = rect.top;
  const availHFromTop = Math.max(240, vh - baseTop - padBottom - footerReserve);

  // Uniformly scale the whole game content (title/HUD/board/etc.) to fill
  // the viewport while preserving aspect ratio. Never overflow horizontally.
  const widthCap = naturalW > 0 ? availW / naturalW : 1;
  const heightCap = naturalH > 0 ? availHFromTop / naturalH : 1;
  // Fit to the viewport so the whole game UI scales as one unit.
  const rawScale = Math.min(widthCap, heightCap);
  // On game over prefer 1:1 so the 300x300 ranking ad is not shrunk and short
  // viewports can scroll instead. Only scale below 1 when required to avoid
  // horizontal overflow on very narrow screens.
  const resultShown = screens.playing.classList.contains("result-shown");
  const minScale = resultShown ? Math.min(1, widthCap) : 0.6;
  const scale = Math.min(Math.max(rawScale, minScale), 3, widthCap);
  let safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;

  // On game over, the ranking ad is the last content that must stay visible.
  // Use its unscaled bottom to keep a clearance above the fixed privacy footer
  // even when font metrics make the footer taller on very narrow phones.
  const ad = resultShown ? document.getElementById("ad-result") : null;
  const adBottom = ad ? ad.getBoundingClientRect().bottom : 0;
  const visibleOffset = ad && adBottom > baseTop ? adBottom - baseTop : naturalH;
  if (resultShown && footerH > 0 && visibleOffset > 0) {
    const maxAdScale = (footerTop - 12 - baseTop) / visibleOffset;
    if (maxAdScale < safeScale) {
      safeScale = Math.max(0.8, maxAdScale);
    }
  }

  content.style.transformOrigin = "top center";
  // When children overflow #game-content's clamped box, scale around the
  // center of the real content extent and translate it to the viewport center
  // so narrow phones neither expand the layout viewport nor shift sideways.
  const originX = rect.left + rect.width / 2;
  const scaledCenterX = originX +
    (rect.left + naturalW / 2 - originX) * safeScale;
  const centerX = appRect.left + appRect.width / 2;
  const rawDx = centerX - scaledCenterX;
  const dx = Math.abs(rawDx) < 0.5 ? 0 : rawDx;
  content.style.transform = dx
    ? `translateX(${dx}px) scale(${safeScale})`
    : `scale(${safeScale})`;
  // Reserve scroll space for the fixed footer only when scaled content would
  // otherwise sit behind it; adding it unconditionally creates blank scrollable
  // space below short screens such as the mobile game-over layout.
  const contentOffsetInApp = rect.top - appRect.top;
  const scaledVisibleBottom = baseTop + visibleOffset * safeScale;
  const extraFooterSpace = footerH > 0 && scaledVisibleBottom > footerTop
    ? footerReserve
    : 0;
  app.style.minHeight = `${
    Math.ceil(contentOffsetInApp + naturalH * safeScale + extraFooterSpace)
  }px`;
}

function scheduleFitBoard(): void {
  if (fitRaf) cancelAnimationFrame(fitRaf);
  fitRaf = requestAnimationFrame(() => {
    fitRaf = 0;
    fitGameToViewport();
    paint();
  });
}

function blockFill(block: Block): string {
  return blockFillCss(blockHue(block));
}

function paintRuleExample(): void {
  const root = document.querySelector("[data-rule-example]");
  if (!root) return;
  for (const el of root.querySelectorAll<HTMLElement>(".rule-cell")) {
    const kind = el.dataset.kind;
    const raw = el.dataset.value;
    if (!kind || raw === undefined) continue;
    const block: Block = kind === "num"
      ? num(Number(raw))
      : op(raw as "+" | "-" | "*" | "/");
    el.textContent = blockLabel(block);
    el.style.background = blockFill(block);
  }
}

function e2eRng(): number {
  return 0.5;
}

function gameOptionsFromUrl(): GameOptions {
  if (isE2e()) return { rng: e2eRng };
  return {};
}

function showScreen(id: ScreenId): void {
  for (const [key, el] of Object.entries(screens)) {
    const active = key === id;
    el.hidden = !active;
    el.classList.toggle("hidden", !active);
  }
  scheduleFitBoard();
}

function setResultOverlayVisible(visible: boolean): void {
  resultOverlay.hidden = !visible;
  resultOverlay.classList.toggle("hidden", !visible);
  screens.playing.classList.toggle("result-shown", visible);
  document.getElementById("screen-stack")?.classList.toggle(
    "result-shown",
    visible,
  );
}

function updateHud(): void {
  if (!game) return;
  scoreEl.textContent = `Score: ${game.scoreRational.toFractionString()}`;
  levelEl.textContent = `Level: ${game.level}`;
  const preview = nextPreview(game.next);
  nextPivotEl.textContent = preview.pivot.label;
  nextPivotEl.style.background = blockFill(game.next.pivot);
  nextSecondaryEl.textContent = preview.secondary.label;
  nextSecondaryEl.style.background = blockFill(game.next.secondary);
}

function prefersReducedMotion(): boolean {
  return typeof matchMedia === "function" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function popScoreHud(): void {
  scoreEl.classList.remove("score-pop");
  // Force a reflow so rapid consecutive clears replay the animation.
  void scoreEl.offsetWidth;
  scoreEl.classList.add("score-pop");
}

function activeCells() {
  if (!game || game.isGameOver) return [];
  return game.current.blocksAt(game.position.x, game.position.y);
}

function paint(): void {
  if (!game || !renderer) return;
  renderer.render(game, activeCells());
  updateHud();
}

function stopPlayLoop(): void {
  if (detachInput) {
    detachInput();
    detachInput = null;
  }
  if (renderer && tickerFn) {
    renderer.removeTicker(tickerFn);
    tickerFn = null;
  }
  dropAccMs = 0;
}

function resetGame(): void {
  game = null;
}

async function startPlay(): Promise<void> {
  await audio.unlock();
  audio.playSe("ui");
  sendPlayEvent();

  document.title = DEFAULT_PAGE_TITLE;
  adWaiter.cancelPending();
  btnRetry.disabled = true;
  setResultOverlayVisible(false);
  stopPlayLoop();
  renderer?.clearEffects();
  resetGame();
  playEnded = false;

  showScreen("playing");
  ensureRenderer();
  scheduleFitBoard();
  const startedAtMs = Date.now();
  playRecord = new PlayRecordBuilder(startedAtMs);
  game = new Game(WIDTH, HEIGHT, {
    ...gameOptionsFromUrl(),
    now: new Date(startedAtMs),
    onEvent: (ev) => {
      switch (ev.type) {
        case "moved":
          audio.playSe("move");
          break;
        case "rotated":
          audio.playSe("rotate");
          break;
        case "locked":
          audio.playSe("drop");
          break;
        case "cleared":
          playRecord?.recordClear(ev.scoreDelta);
          audio.playSe("clear");
          renderer?.triggerClearEffect(
            ev.cells,
            ev.scoreRational,
            prefersReducedMotion(),
          );
          popScoreHud();
          break;
        case "levelup":
          audio.playSe("levelup");
          break;
        case "gameover":
          audio.playSe("gameover");
          break;
      }
    },
  });
  const guideMode = isFirstPlay();
  const baseGuideRoot = document.getElementById("guide-overlay");
  const guideRoots: HTMLElement[] = baseGuideRoot ? [baseGuideRoot] : [];

  const controller = createGameController(game);
  let guide: OperationGuide | null = null;
  if (guideMode && guideRoots.length > 0) {
    guide = new OperationGuide(guideRoots, { touch: isTouchDevice() });
  }

  const handleAction = (action: GameAction) => {
    if (guide && !guide.isComplete && !game?.isGameOver) {
      if (guide.advanceOn(action)) {
        sendTutorialEvent(action);
        if (guide.isComplete) {
          sendTutorialCompletedEvent();
        }
      }
    }
    controller(action);
    paint();
    if (guide && guide.isComplete) {
      guide = null;
      if (game && !game.isGameOver && !tickerFn && renderer) {
        dropAccMs = 0;
        tickerFn = makeTicker();
        renderer.addTicker(tickerFn);
      }
    }
    if (game?.isGameOver) {
      if (guide) {
        guide.hide();
        guide = null;
      }
      endPlay();
    }
  };

  detachInput = attachSources(handleAction, [
    createKeyboardSource(),
    createTouchPadSource(),
  ]);
  dropAccMs = 0;
  paint();

  if (game.isGameOver) {
    endPlay();
    return;
  }

  audio.startBgm();
  if (guide) {
    guide.show();
  } else {
    tickerFn = makeTicker();
    ensureRenderer().addTicker(tickerFn);
  }
}

function makeTicker(): () => void {
  return () => {
    if (!game || !renderer) return;
    if (game.isGameOver) {
      endPlay();
      return;
    }
    const advance = advanceDrop(
      dropAccMs,
      renderer.deltaMS,
      dropIntervalMs(game.level),
    );
    dropAccMs = advance.remainderMs;
    for (let i = 0; i < advance.ticks; i++) {
      playRecord?.recordTick();
      game.tick();
      if (game.isGameOver) break;
    }
    paint();
    if (game.isGameOver) endPlay();
  };
}

function syncRankingAdVisibility(): void {
  if (!rankingAdOverlay || !highscoreSelfEl) return;
  const adVisible = !rankingAdOverlay.hidden;
  // When ad is visible, show ad-only rows (duplicates of top-5 rows shown below ad for visibility).
  // When ad is closed, hide those duplicates because the top-5 list is visible again.
  for (const el of highscoreSelfEl.querySelectorAll<HTMLElement>("[data-ad-only='true']")) {
    el.hidden = !adVisible;
    el.style.display = adVisible ? "" : "none";
  }
  // When the player is in top 5, the self row is duplicated below the ad for visibility
  // while covered. Hide that duplicate when ad is closed to avoid showing it twice.
  const selfDupVisibleWhenAdClosed = highscoreSelfEl.dataset.visibleWhenAdClosed !== "false";
  if (!selfDupVisibleWhenAdClosed) {
    // the first child is the self row in this case
    const first = highscoreSelfEl.firstElementChild as HTMLElement | null;
    if (first && !first.dataset.adOnly) {
      // keep self visible below ad? Actually when ad closed, top5 shows it; hide duplicate.
      // But only hide the self duplicate; keep "below" if it's outside top5 (not ad-only).
      // We marked the container.
      first.hidden = !adVisible;
      first.style.display = adVisible ? "" : "none";
    }
  }
}

function formatRankingSeason(now: Date = new Date()): string {
  const w = getWeekWindowContaining(now);
  const toDate = (s: string) => {
    const [d] = s.split(" ");
    const parts = d.split("/");
    return `${parts[1]}/${parts[2]}`;
  };
  return `シーズン: ${toDate(w.start)} 00:00 〜 ${toDate(w.end)} 23:59 (JST)`;
}

function scoreDisplay(entry: HighScoreEntry): string {
  // Stored scores are rounded to 0.1; reconstruct rational-ish display.
  const n = entry.score;
  if (Number.isInteger(n)) return String(n);
  // common case 1 decimal from division; show as fraction when denominator small? keep decimal+fraction style not needed in list
  // represent as reduced fraction of tenths
  const tenths = Math.round(n * 10);
  const g = (a: number, b: number): number => b === 0 ? a : g(b, a % b);
  const gg = g(Math.abs(tenths), 10);
  const num = tenths / gg;
  const den = 10 / gg;
  if (den === 1) return String(num);
  return `${num}/${den}`;
}

function renderHighScores(entries: HighScoreEntry[], highlight?: { id?: string; at: number; score: number; name: string }): void {
  if (!highscoreListEl) return;
  highscoreListEl.replaceChildren();
  if (highscoreSelfEl) highscoreSelfEl.replaceChildren();
  if (rankingSeasonEl) rankingSeasonEl.textContent = formatRankingSeason(new Date());

  const sorted = [...entries].sort((a, b) => b.score - a.score || b.at - a.at);
  const top = sorted.slice(0, 5);
  let selfIndex = -1;
  if (highlight) {
    selfIndex = sorted.findIndex((e) =>
      (highlight.id && e.id ? e.id === highlight.id : false) &&
      e.at === highlight.at && e.score === highlight.score
    );
    if (selfIndex < 0) {
      selfIndex = sorted.findIndex((e) => e.at === highlight.at && e.score === highlight.score && e.name === highlight.name);
    }
  }

  const makeItem = (entry: HighScoreEntry, rank: number, self: boolean): HTMLLIElement => {
    const li = document.createElement("li");
    li.className = "highscore-item" + (self ? " is-self" : "");
    const rankEl = document.createElement("span");
    rankEl.className = "highscore-rank";
    rankEl.textContent = `${rank}.`;
    const name = document.createElement("span");
    name.className = "highscore-name";
    name.textContent = displayPlayerName(entry.name) + (self ? " (あなた)" : "");
    const score = document.createElement("span");
    score.className = "highscore-score";
    score.textContent = scoreDisplay(entry);
    li.append(rankEl, name, score);
    return li;
  };

  if (top.length === 0 && !highlight) {
    const li = document.createElement("li");
    li.className = "highscore-empty";
    li.textContent = "まだ記録がありません";
    highscoreListEl.append(li);
    syncRankingAdVisibility();
    return;
  }

  top.forEach((entry, i) => {
    highscoreListEl.append(makeItem(entry, i + 1, i === selfIndex));
  });

  // Show self (highlighted) and one person below self.
  // The self row is also placed below the ad overlay so it remains visible when
  // the top-5 area is covered by the ad (priority when self is within top 5).
  if (highlight && highscoreSelfEl) {
    if (selfIndex >= 0) {
      const inTop5 = selfIndex < 5;
      // When self is in top 5, show self below the ad so it remains visible
      // while the overlay covers the top list. When outside top 5, always show.
      if (inTop5) {
        highscoreSelfEl.dataset.visibleWhenAdClosed = "false";
      } else {
        delete highscoreSelfEl.dataset.visibleWhenAdClosed;
      }
      highscoreSelfEl.append(makeItem(sorted[selfIndex], selfIndex + 1, true));
      const below = selfIndex + 1;
      // Show the person below self (up to 1).
      if (below < sorted.length) {
        // Avoid duplicating a row that is already visible in the top-5 list
        // when the overlay is closed (i.e. when self is in top 5 and below is also in top 5).
        const belowInTop5 = below < 5;
        if (!(inTop5 && belowInTop5)) {
          highscoreSelfEl.append(makeItem(sorted[below], below + 1, false));
        } else {
          // Still show when ad covers top 5; mark so CSS/JS can manage.
          const item = makeItem(sorted[below], below + 1, false);
          item.dataset.adOnly = "true";
          highscoreSelfEl.append(item);
        }
      }
    } else {
      delete highscoreSelfEl.dataset.visibleWhenAdClosed;
      // not found in stored ranking (e.g. storage disabled) -> show as next rank
      const rank = sorted.length + 1;
      highscoreSelfEl.append(makeItem({ name: highlight.name, score: highlight.score, at: highlight.at, id: highlight.id }, rank, true));
    }
  }
  syncRankingAdVisibility();
}

function syncPlayerNameInput(): void {
  if (playerNameTitleInput) playerNameTitleInput.value = playerName;
}

function commitPlayerName(source?: HTMLInputElement | null): void {
  const input = source ?? playerNameTitleInput;
  const next = setStoredPlayerName(input?.value ?? playerName);
  playerName = next.name;
  syncPlayerNameInput();
}

function endPlay(): void {
  if (playEnded) return;
  playEnded = true;
  audio.stopBgm();
  const finalScore = game?.score ?? 0;
  const finalRational = game?.scoreRational ?? Rational.zero();
  // Hide any lingering guide overlay.
  const guideEl = document.getElementById("guide-overlay");
  if (guideEl) {
    guideEl.hidden = true;
    guideEl.classList.add("hidden");
  }
  stopPlayLoop();
  const record = playRecord?.snapshot({
    playerId,
    score: finalScore,
    level: game?.level ?? 0,
  });
  if (record) {
    sendGameOverEvent({
      score: record.score,
      playerId: record.playerId,
      playLog: encodePlayLog(record),
    });
  } else {
    sendGameOverEvent();
  }
  sendXEvent(finalScore);
  if (game && renderer) {
    renderer.clearEffects();
    renderer.render(game, []);
    updateHud();
  }
  const thumb = renderer?.snapshotDataURL(640) ?? null;
  if (resultBoardImg) {
    if (thumb) {
      resultBoardImg.src = thumb;
      resultBoardImg.hidden = false;
    } else {
      resultBoardImg.removeAttribute("src");
      resultBoardImg.hidden = true;
    }
  }
  const shareUrl = location.href;
  const fraction = finalRational.toFractionString();
  const decimal = finalRational.toDecimalFixed();
  resultScoreEl.replaceChildren();
  resultScoreEl.append("Score: ");
  if (finalRational.isInteger()) {
    const main = document.createElement("span");
    main.className = "score-main";
    main.textContent = fraction;
    resultScoreEl.append(main);
  } else {
    // Fraction primary, decimal secondary (no KaTeX).
    const main = document.createElement("span");
    main.className = "score-main score-fraction-main";
    main.textContent = fraction;
    const sub = document.createElement("span");
    sub.className = "score-decimal-sub";
    sub.textContent = ` (${decimal})`;
    resultScoreEl.append(main, sub);
  }

  const playedAt = Date.now();
  const ranking = addHighScore({
    name: playerName,
    score: finalScore,
    at: playedAt,
    id: playerId,
  });
  renderHighScores(ranking, { id: playerId, at: playedAt, score: finalScore, name: playerName });
  syncPlayerNameInput();

  const shareContainer = document.getElementById("share-buttons");
  if (shareContainer) {
    renderShareButtons(shareContainer, {
      score: finalScore,
      url: shareUrl,
      imageDataUrl: thumb,
    });
  }
  document.title = `Score: ${decimal} | ${DEFAULT_PAGE_TITLE}`;
  btnRetry.disabled = true;
  setResultOverlayVisible(true);
  // The result overlay is in flow so it never covers the final board or ads.
  // Refit now that the content is taller so the result card and 300x300 ad
  // stay within the viewport.
  scheduleFitBoard();

  // Ad overlay on top-5 area (closable). Show even if ad may not fill.
  if (rankingAdOverlay) {
    rankingAdOverlay.hidden = false;
    rankingAdOverlay.classList.remove("hidden");
  }
  syncRankingAdVisibility();
  requestAdsIn(adResult);
  adWaiter.waitForAdDisplayed(adResult, () => {
    btnRetry.disabled = false;
  });
}

paintRuleExample();
syncPlayerNameInput();
if (playerNameTitleInput) {
  playerNameTitleInput.addEventListener("change", () => commitPlayerName(playerNameTitleInput));
  playerNameTitleInput.addEventListener("blur", () => commitPlayerName(playerNameTitleInput));
}
if (rankingAdClose && rankingAdOverlay) {
  rankingAdClose.addEventListener("click", () => {
    rankingAdOverlay.hidden = true;
    rankingAdOverlay.classList.add("hidden");
    syncRankingAdVisibility();
  });
}
renderHighScores(loadHighScores());
btnStart.addEventListener("click", () => {
  commitPlayerName(playerNameTitleInput);
  void startPlay();
});
btnRetry.addEventListener("click", () => {
  if (btnRetry.disabled) return;
  void startPlay();
});

ensureRenderer();
fitGameToViewport();
paint();
showScreen("title");
initControlsCarousel();
setResultOverlayVisible(false);
btnRetry.disabled = true;
requestAdsIn(adTitle);
requestAdsIn(adSideLeft);
requestAdsIn(adSideRight);

globalThis.addEventListener("resize", () => {
  scheduleFitBoard();
});
globalThis.visualViewport?.addEventListener("resize", () => {
  scheduleFitBoard();
});

if ("serviceWorker" in navigator) {
  globalThis.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  });
}
