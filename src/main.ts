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
import { computeViewportFit, type ViewportFitInput } from "./viewport-fit.ts";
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
  encodePlayLog,
  getOrCreatePlayerIdentity,
  loadHighScores,
  normalizePlayerName,
  PlayRecordBuilder,
  setStoredPlayerName,
} from "./play-record.ts";
import {
  formatJstDateTime,
  getWeekWindowContaining,
} from "../scripts/fetch-ranking.ts";
import {
  buildGlobalRankingView,
  formatRankingName,
  formatRankingScore,
  type GlobalRankingFile,
  isAnonymousDisplay,
  parseRankingFile,
  type RankingViewEntry,
  selectCurrentWeek,
  type SelfRankingInput,
  sortRankingViewEntries,
  splitRankingForDisplay,
} from "./global-ranking.ts";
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
const playerNameTitleInput = document.getElementById("player-name-title") as
  | HTMLInputElement
  | null;
const highscoreListEl = document.getElementById("highscore-list");
const highscoreSelfEl = document.getElementById("highscore-self");
const rankingSeasonEl = document.getElementById("ranking-season");
const rankingAdOverlay = document.getElementById("ranking-ad-overlay");
const rankingAdClose = document.getElementById("ranking-ad-close") as
  | HTMLButtonElement
  | null;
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
/** PC viewport-fit scale baseline (keyed by viewport size) to keep the content
 *  column from resizing when switching between playing and game over. */
let pcFitBaseline: { key: string; scale: number } | null = null;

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
  const bodyStyles = getComputedStyle(document.body);
  const padBottom = parseFloat(bodyStyles.paddingBottom) || 0;

  // Fit the board at its natural size before measuring, so both title and
  // playing layouts use the same baseline and don't jump on first start.
  if (renderer) {
    renderer.fit(320, 400);
  }

  const rect = content.getBoundingClientRect();
  const appRect = app.getBoundingClientRect();
  // On PC the hidden title screen stays in the grid stack to keep a constant
  // layout height. Cache the settled scale for this viewport size so small
  // height or footer differences on game over cannot rescale (and therefore
  // resize) the whole content column. Mobile intentionally drops the title
  // screen on game over, so it always refits from scratch.
  const isPc = globalThis.innerWidth > 759;
  const viewportKey = `${globalThis.innerWidth}x${getViewportHeight()}`;
  if (!isPc || pcFitBaseline?.key !== viewportKey) {
    pcFitBaseline = null;
  }
  // #game-content is clamped by max-width:100%, but the result card can still
  // overflow it on very narrow phones (the 300px ad needs 316px minimum plus
  // card padding). Measure scrollWidth too so the fitter scales the real width
  // instead of letting the layout viewport expand and zoom the whole page out.
  const naturalW =
    Math.max(rect.width, content.offsetWidth, content.scrollWidth) ||
    getAppContentWidth();
  const naturalH = rect.height || content.offsetHeight || 1;
  const baseTop = rect.top;

  // On game over, the ranking ad is the last content that must stay visible.
  // Measure its unscaled bottom while transform is reset.
  const resultShown = screens.playing.classList.contains("result-shown");
  const ad = resultShown ? document.getElementById("ad-result") : null;
  const adBottom = ad ? ad.getBoundingClientRect().bottom : 0;
  const visibleOffset = ad && adBottom > baseTop
    ? adBottom - baseTop
    : naturalH;

  const measureFooter = () => {
    const vh = getViewportHeight();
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
    return { vh, footerH, footerTop };
  };

  const applyFit = (input: ViewportFitInput) => {
    const result = computeViewportFit(input);
    const { scale, dx, minHeight } = result;
    content.style.transformOrigin = "top center";
    content.style.transform = dx
      ? `translateX(${dx}px) scale(${scale})`
      : `scale(${scale})`;
    app.style.minHeight = `${minHeight}px`;
    return result;
  };

  const baseInput: ViewportFitInput = {
    availW: getAppContentWidth(),
    vh: getViewportHeight(),
    baseTop,
    contentLeft: rect.left,
    contentWidth: rect.width,
    appLeft: appRect.left,
    appWidth: appRect.width,
    appTop: appRect.top,
    naturalW,
    naturalH,
    visibleOffset,
    padBottom,
    footerH: 0,
    footerTop: 0,
    resultShown,
    baselineScale: pcFitBaseline?.scale,
  };

  // Pass 1: apply a first fit that already respects widthCap. While content was
  // unscaled on narrow phones, its overflowing children expanded the mobile
  // layout viewport (innerWidth), which widened the fixed footer and shrank its
  // wrapped height. Applying this transform shrinks the layout viewport back.
  const initialFooter = measureFooter();
  applyFit({ ...baseInput, ...initialFooter });

  // Pass 2: re-measure footer geometry and available width in the settled
  // layout viewport so footer clearance uses the footer's real wrapped height.
  const settledFooter = measureFooter();
  const settled = applyFit({
    ...baseInput,
    availW: getAppContentWidth(),
    ...settledFooter,
  });
  if (isPc && !pcFitBaseline) {
    pcFitBaseline = { key: viewportKey, scale: settled.scale };
  }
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

let cachedGlobalRanking: GlobalRankingFile | null = null;

async function fetchGlobalRanking(): Promise<GlobalRankingFile | null> {
  try {
    const res = await fetch("ranking.json", {
      cache: "no-store",
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) return null;
    return parseRankingFile(await res.json());
  } catch {
    return null;
  }
}

function formatRankingSeason(
  season?: { start: string; end: string },
  now: Date = new Date(),
): string {
  const w = season ?? getWeekWindowContaining(now);
  const toDate = (s: string) => {
    const [d] = s.split(" ");
    const parts = d.split("/");
    return `${parts[1]}/${parts[2]}`;
  };
  return `シーズン: ${toDate(w.start)} 00:00 〜 ${toDate(w.end)} 23:59 (JST)`;
}

function isRankingAdOverlayVisible(): boolean {
  return !!rankingAdOverlay && !rankingAdOverlay.hidden &&
    !rankingAdOverlay.classList.contains("hidden");
}

function syncPinnedSelfVisibility(): void {
  if (!highscoreSelfEl) return;
  const showPinned = isRankingAdOverlayVisible();
  for (const el of highscoreSelfEl.querySelectorAll<HTMLElement>(
    "[data-pinned-self='true']",
  )) {
    el.hidden = !showPinned;
    el.style.display = showPinned ? "" : "none";
  }
  for (const el of highscoreSelfEl.querySelectorAll<HTMLElement>(
    "[data-self-heading='true']",
  )) {
    // Keep the heading in flow while the pinned row is shown so the shared grid
    // cell keeps the exact same height when the ad overlay opens or closes.
    el.style.visibility = showPinned ? "hidden" : "visible";
  }
  // Hide the list container when all children are hidden (prevents stray margin).
  const hasVisible = Array.from(highscoreSelfEl.children).some((child) => {
    const el = child as HTMLElement;
    return !el.hidden && el.style.display !== "none";
  });
  highscoreSelfEl.style.display = hasVisible ? "" : "none";
}

function makeRankingItem(entry: RankingViewEntry): HTMLLIElement {
  const li = document.createElement("li");
  li.className = "highscore-item" + (entry.self ? " is-self" : "");
  if (isAnonymousDisplay(entry)) li.classList.add("is-anonymous");
  const rankEl = document.createElement("span");
  rankEl.className = "highscore-rank";
  rankEl.textContent = `${entry.rank}.`;
  const nameEl = document.createElement("span");
  nameEl.className = "highscore-name";
  nameEl.textContent = formatRankingName(entry);
  const scoreEl = document.createElement("span");
  scoreEl.className = "highscore-score";
  scoreEl.textContent = formatRankingScore(entry.score);
  li.append(rankEl, nameEl, scoreEl);
  return li;
}

function renderRanking(
  entries: RankingViewEntry[],
  season?: { start: string; end: string },
): void {
  if (!highscoreListEl) return;
  highscoreListEl.replaceChildren();
  if (highscoreSelfEl) highscoreSelfEl.replaceChildren();
  if (rankingSeasonEl) {
    rankingSeasonEl.textContent = formatRankingSeason(season);
  }

  const { top, rest } = splitRankingForDisplay(entries, 5);
  if (top.length === 0 && rest.length === 0) {
    const li = document.createElement("li");
    li.className = "highscore-empty";
    li.textContent = "まだ記録がありません";
    highscoreListEl.append(li);
    return;
  }

  top.forEach((entry) => {
    highscoreListEl.append(makeRankingItem(entry));
  });

  // Show all ranks below top 5 in a scrollable area. When the player is in the
  // top 5, also pin their row here so it stays visible while the ad overlay
  // covers the top list (without duplicating rows that are already in rest).
  // The pinned copy is hidden once the ad overlay is closed, because the top
  // list becomes visible again.
  if (highscoreSelfEl) {
    const selfInTop = top.find((e) => e.self);
    if (selfInTop) {
      // A heading occupies the same grid cell as the pinned self row. When the
      // pinned row is hidden (ad closed), the heading takes its place so the
      // ranking board height never changes.
      const heading = document.createElement("li");
      heading.className = "highscore-self-heading";
      heading.dataset.selfHeading = "true";
      heading.textContent = rest.length > 0 ? "6位以下" : "";
      highscoreSelfEl.append(heading);
      const pinned = makeRankingItem(selfInTop);
      pinned.dataset.pinnedSelf = "true";
      highscoreSelfEl.append(pinned);
    }
    rest.forEach((entry) => {
      highscoreSelfEl.append(makeRankingItem(entry));
    });
  }

  syncPinnedSelfVisibility();
}

function localRankingView(
  highlight?: SelfRankingInput & { at: number },
): RankingViewEntry[] {
  const entries: RankingViewEntry[] = loadHighScores().map((e) => ({
    rank: 0,
    playerId: e.id,
    name: e.name,
    score: e.score,
    at: e.at,
    playedAt: formatJstDateTime(new Date(e.at)),
    self: false,
  }));
  if (highlight) {
    const name = normalizePlayerName(highlight.name);
    const idx = highlight.playerId
      ? entries.findIndex((e) =>
        e.playerId === highlight.playerId && e.at === highlight.at &&
        e.score === highlight.score
      )
      : -1;
    if (idx >= 0) {
      entries[idx] = { ...entries[idx], name, self: true };
    } else {
      entries.push({
        rank: 0,
        playerId: highlight.playerId,
        name,
        score: highlight.score,
        at: highlight.at,
        playedAt: highlight.playedAt ??
          formatJstDateTime(new Date(highlight.at)),
        level: highlight.level,
        self: true,
      });
    }
  }
  return sortRankingViewEntries(entries);
}

async function showRanking(
  highlight?: SelfRankingInput & { at: number },
): Promise<void> {
  const now = new Date(highlight?.at ?? Date.now());
  const file = cachedGlobalRanking ?? await fetchGlobalRanking();
  if (file) {
    cachedGlobalRanking = file;
    const week = selectCurrentWeek(file, now);
    renderRanking(
      buildGlobalRankingView(file, now, highlight),
      week ?? undefined,
    );
  } else {
    renderRanking(localRankingView(highlight));
  }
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

async function endPlay(): Promise<void> {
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
      playerName,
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
  addHighScore({
    name: playerName,
    score: finalScore,
    at: playedAt,
    id: playerId,
  });
  await showRanking({
    playerId,
    name: playerName,
    score: finalScore,
    at: playedAt,
    level: game?.level ?? 0,
    playedAt: formatJstDateTime(new Date(playedAt)),
  });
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
  syncPinnedSelfVisibility();
  requestAdsIn(adResult);
  adWaiter.waitForAdDisplayed(adResult, () => {
    btnRetry.disabled = false;
  });
}

paintRuleExample();
syncPlayerNameInput();
if (playerNameTitleInput) {
  playerNameTitleInput.addEventListener(
    "change",
    () => commitPlayerName(playerNameTitleInput),
  );
  playerNameTitleInput.addEventListener(
    "blur",
    () => commitPlayerName(playerNameTitleInput),
  );
}
if (rankingAdClose && rankingAdOverlay) {
  rankingAdClose.addEventListener("click", () => {
    rankingAdOverlay.hidden = true;
    rankingAdOverlay.classList.add("hidden");
    syncPinnedSelfVisibility();
  });
}
renderRanking(localRankingView());
void fetchGlobalRanking().then((file) => {
  if (!file) return;
  cachedGlobalRanking = file;
  renderRanking(buildGlobalRankingView(file, new Date()));
});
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
