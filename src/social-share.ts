/**
 * Social sharing module for game results (Issue #46).
 */

export const HASHTAG = "#MathchThree";

export function buildShareText(score: number, url: string): string {
  return `スコアは ${score.toFixed(2)} でした。 ${url} ${HASHTAG}`;
}

export function dataUrlToFile(dataUrl: string | null, filename: string): File | null {
  if (!dataUrl || !dataUrl.startsWith("data:")) return null;
  try {
    const parts = dataUrl.split(",");
    if (parts.length < 2) return null;
    const mimeMatch = parts[0].match(/:(.*?);/);
    const mime = mimeMatch ? mimeMatch[1] : "image/png";
    const bstr = atob(parts[1]);
    let n = bstr.length;
    const u8arr = new Uint8Array(n);
    while (n--) {
      u8arr[n] = bstr.charCodeAt(n);
    }
    return new File([u8arr], filename, { type: mime });
  } catch {
    return null;
  }
}

export interface ShareOptions {
  score: number;
  url: string;
  imageDataUrl?: string | null;
}

function svgIcon(pathD: string, viewBox = "0 0 24 24"): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", viewBox);
  svg.setAttribute("width", "20");
  svg.setAttribute("height", "20");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.classList.add("share-icon");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", pathD);
  path.setAttribute("fill", "currentColor");
  svg.appendChild(path);
  return svg;
}

function setIconButton(el: HTMLElement, label: string, icon: SVGSVGElement): void {
  el.replaceChildren(icon);
  el.setAttribute("aria-label", label);
  el.setAttribute("title", label);
}

export function renderShareButtons(
  container: HTMLElement,
  options: ShareOptions,
): void {
  container.innerHTML = "";
  const shareText = buildShareText(options.score, options.url);
  const imageFile = dataUrlToFile(options.imageDataUrl ?? null, "final-board.png");

  // Icons: simple inline SVG shapes (no third-party trademark assets).
  // 1. X
  const xBtn = document.createElement("a");
  xBtn.className = "share-button share-x";
  xBtn.href = `https://x.com/intent/tweet?text=${encodeURIComponent(shareText)}`;
  xBtn.target = "_blank";
  xBtn.rel = "noopener";
  // "X" glyph shape
  setIconButton(xBtn, "Xでシェア", svgIcon("M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"));
  container.appendChild(xBtn);

  // 2. LINE
  const lineBtn = document.createElement("a");
  lineBtn.className = "share-button share-line";
  lineBtn.href = `https://social-plugins.line.me/lineit/share?url=${encodeURIComponent(
    `${options.url}?text=${encodeURIComponent(shareText)}`,
  )}`;
  lineBtn.target = "_blank";
  lineBtn.rel = "noopener";
  // LINE app icon (speech bubble with LINE logotype)
  setIconButton(lineBtn, "LINEで送る", svgIcon("M19.365 9.863c.349 0 .63.285.63.631 0 .345-.281.63-.63.63H17.61v1.125h1.755c.349 0 .63.283.63.63 0 .344-.281.629-.63.629h-2.386c-.345 0-.627-.285-.627-.629V8.108c0-.345.282-.63.63-.63h2.386c.346 0 .627.285.627.63 0 .349-.281.63-.63.63H17.61v1.125h1.755zm-3.855 3.016c0 .27-.174.51-.432.596-.064.021-.133.031-.199.031-.211 0-.391-.09-.51-.25l-2.443-3.317v2.94c0 .344-.279.629-.631.629-.346 0-.626-.285-.626-.629V8.108c0-.27.173-.51.43-.595.06-.023.136-.033.194-.033.195 0 .375.104.495.254l2.462 3.33V8.108c0-.345.282-.63.63-.63.345 0 .63.285.63.63v4.771zm-5.741 0c0 .344-.282.629-.631.629-.345 0-.627-.285-.627-.629V8.108c0-.345.282-.63.63-.63.346 0 .628.285.628.63v4.771zm-2.466.629H4.917c-.345 0-.63-.285-.63-.629V8.108c0-.345.285-.63.63-.63.348 0 .63.285.63.63v4.141h1.756c.348 0 .629.283.629.63 0 .344-.282.629-.629.629M24 10.314C24 4.943 18.615.572 12 .572S0 4.943 0 10.314c0 4.811 4.27 8.842 10.035 9.608.391.082.923.258 1.058.59.12.301.079.766.038 1.08l-.164 1.02c-.045.301-.24 1.186 1.049.645 1.291-.539 6.916-4.078 9.436-6.975C23.176 14.393 24 12.458 24 10.314"));
  container.appendChild(lineBtn);

  // 3. Instagram
  const instaBtn = document.createElement("button");
  instaBtn.type = "button";
  instaBtn.className = "share-button share-instagram";
  setIconButton(instaBtn, "Instagramでシェア", svgIcon("M7 2C4.24 2 2 4.24 2 7v10c0 2.76 2.24 5 5 5h10c2.76 0 5-2.24 5-5V7c0-2.76-2.24-5-5-5H7zm0 2h10c1.66 0 3 1.34 3 3v10c0 1.66-1.34 3-3 3H7c-1.66 0-3-1.34-3-3V7c0-1.66 1.34-3 3-3zm11 1.5a1 1 0 100 2 1 1 0 000-2zM12 7a5 5 0 100 10 5 5 0 000-10zm0 2a3 3 0 110 6 3 3 0 010-6z"));
  instaBtn.addEventListener("click", async () => {
    if (
      imageFile &&
      typeof navigator !== "undefined" &&
      navigator.canShare &&
      navigator.canShare({ files: [imageFile] })
    ) {
      try {
        await navigator.share({
          files: [imageFile],
          text: shareText,
        });
        return;
      } catch (err: unknown) {
        if (err instanceof Error && err.name === "AbortError") return;
      }
    }
    if (options.imageDataUrl) {
      const a = document.createElement("a");
      a.href = options.imageDataUrl;
      a.download = "final-board.png";
      a.click();
    }
    globalThis.open("https://www.instagram.com/", "_blank", "noopener");
  });
  container.appendChild(instaBtn);

  // 4. Native share / copy
  const nativeBtn = document.createElement("button");
  nativeBtn.type = "button";
  nativeBtn.className = "share-button share-native";
  // share icon (arrow out of box)
  setIconButton(nativeBtn, "共有", svgIcon("M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11A2.99 2.99 0 0018 7a3 3 0 10-3-3c0 .24.04.47.09.7L8.04 8.81A2.99 2.99 0 006 8a3 3 0 100 6c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65A2.92 2.92 0 0018 22a2.92 2.92 0 002.92-2.92A2.92 2.92 0 0018 16.08z"));
  nativeBtn.addEventListener("click", async () => {
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      const shareData: ShareData = {
        title: "Mathch-Three",
        text: shareText,
        url: options.url,
      };
      if (
        imageFile &&
        typeof navigator.canShare === "function" &&
        navigator.canShare({ files: [imageFile] })
      ) {
        shareData.files = [imageFile];
      }
      try {
        await navigator.share(shareData);
        return;
      } catch (err: unknown) {
        if (err instanceof Error && err.name === "AbortError") return;
      }
    }

    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(shareText);
        nativeBtn.classList.add("copied");
        setIconButton(nativeBtn, "コピー完了", svgIcon("M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z"));
        setTimeout(() => {
          nativeBtn.classList.remove("copied");
          setIconButton(nativeBtn, "共有", svgIcon("M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11A2.99 2.99 0 0018 7a3 3 0 10-3-3c0 .24.04.47.09.7L8.04 8.81A2.99 2.99 0 006 8a3 3 0 100 6c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65A2.92 2.92 0 0018 22a2.92 2.92 0 002.92-2.92A2.92 2.92 0 0018 16.08z"));
        }, 2000);
      }
    } catch {
      // no-op
    }
  });
  container.appendChild(nativeBtn);
}
