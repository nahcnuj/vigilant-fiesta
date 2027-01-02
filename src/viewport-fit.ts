/**
 * Pure viewport-fit computation for #game-content and #app.
 *
 * Kept DOM-free so the scaling, centering, and footer clearance math can be
 * unit-tested with measured geometry from real browsers.
 */
export interface ViewportFitInput {
  /** Available content width in px (body padding and app width considered). */
  availW: number;
  /** Visual viewport height in px. */
  vh: number;
  /** Untransformed #game-content top in viewport coordinates. */
  baseTop: number;
  /** Untransformed #game-content left in viewport coordinates. */
  contentLeft: number;
  /** Untransformed (clamped) #game-content box width. */
  contentWidth: number;
  /** Untransformed #app left in viewport coordinates. */
  appLeft: number;
  /** Untransformed #app width. */
  appWidth: number;
  /** Untransformed #app top in viewport coordinates. */
  appTop: number;
  /** Full natural width including overflowing descendants (scrollWidth). */
  naturalW: number;
  /** Natural content height. */
  naturalH: number;
  /** Untransformed offset from content top to the last must-see element (ad bottom). */
  visibleOffset: number;
  /** Body bottom padding in px. */
  padBottom: number;
  /** Fixed footer height in px (0 when hidden/absent). */
  footerH: number;
  /** Fixed footer top expressed in vh coordinates. */
  footerTop: number;
  /** Whether the game-over result card is shown. */
  resultShown: boolean;
  /** Scale captured from the initial PC layout at this viewport size.
   *  Keeps the whole content column from resizing when small height/footer
   *  differences between playing and game over would otherwise change the
   *  height-based scale. Always clamped by `widthCap` and ad clearance. */
  baselineScale?: number;
}

export interface ViewportFitResult {
  scale: number;
  dx: number;
  minHeight: number;
}

/** Extra clearance target above the footer's 12px minimum, guarding subpixel rounding. */
const AD_FOOTER_CLEARANCE = 14;

export function computeViewportFit(input: ViewportFitInput): ViewportFitResult {
  const {
    availW,
    vh,
    baseTop,
    contentLeft,
    contentWidth,
    appLeft,
    appWidth,
    appTop,
    naturalW,
    naturalH,
    padBottom,
    footerH,
    footerTop,
    resultShown,
  } = input;

  const footerReserve = footerH > 0 ? footerH + 16 : 8;
  const availHFromTop = Math.max(240, vh - baseTop - padBottom - footerReserve);

  // Uniformly scale the whole game content while preserving aspect ratio.
  const widthCap = naturalW > 0 ? availW / naturalW : 1;
  const heightCap = naturalH > 0 ? availHFromTop / naturalH : 1;
  const rawScale = Math.min(widthCap, heightCap);
  // On game over prefer 1:1 so the 300x300 ranking ad is not shrunk and short
  // viewports can scroll instead. Only scale below 1 when required to avoid
  // horizontal overflow on very narrow screens.
  const minScale = resultShown ? Math.min(1, widthCap) : 0.6;
  const fittedScale = Math.min(Math.max(rawScale, minScale), 3, widthCap);
  const baselineScale = input.baselineScale;
  // On PC, reuse the scale measured on the initial layout so switching to
  // game over never resizes the content column due to small natural-height or
  // footer-height differences. Keep the width cap as a hard upper bound.
  const scale = baselineScale !== undefined
    ? Math.min(baselineScale, widthCap)
    : fittedScale;
  let safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;

  // On game over, the ranking ad is the last content that must stay visible.
  // Keep a 14px target gap (2px buffer over the 12px minimum clearance) above
  // the fixed privacy footer.
  const visibleOffset = input.visibleOffset > 0 ? input.visibleOffset : naturalH;
  if (resultShown && footerH > 0 && visibleOffset > 0) {
    const maxAdScale = (footerTop - AD_FOOTER_CLEARANCE - baseTop) / visibleOffset;
    if (maxAdScale < safeScale) {
      safeScale = Math.min(Math.max(0.8, maxAdScale), widthCap);
    }
  }

  // Scale around the center of the real content extent and translate it to the
  // viewport center so narrow phones neither expand the layout viewport nor
  // shift sideways when children overflow #game-content's clamped box.
  const originX = contentLeft + contentWidth / 2;
  const scaledCenterX = originX +
    (contentLeft + naturalW / 2 - originX) * safeScale;
  const centerX = appLeft + appWidth / 2;
  const rawDx = centerX - scaledCenterX;
  const dx = Math.abs(rawDx) < 0.5 ? 0 : rawDx;

  // Reserve scroll space for the fixed footer only when scaled content would
  // otherwise sit behind it; adding it unconditionally creates blank scrollable
  // space below short screens such as the mobile game-over layout.
  const contentOffsetInApp = baseTop - appTop;
  const scaledVisibleBottom = baseTop + visibleOffset * safeScale;
  const extraFooterSpace = footerH > 0 && scaledVisibleBottom > footerTop
    ? footerReserve
    : 0;
  const minHeight = Math.ceil(
    contentOffsetInApp + naturalH * safeScale + extraFooterSpace,
  );

  return { scale: safeScale, dx, minHeight };
}
