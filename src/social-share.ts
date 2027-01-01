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
  // speech bubble with "LINE" simplified as chat bubble icon
  setIconButton(lineBtn, "LINEで送る", svgIcon("M12 3C6.477 3 2 6.582 2 11c0 2.387 1.2 4.52 3.117 6.01-.103.86-.62 2.39-.71 2.76-.11.45.165.444.347.323.143-.095 2.27-1.54 3.19-2.165.66.122 1.35.186 2.056.186 5.523 0 10-3.582 10-8.114C20 6.582 17.523 3 12 3zm-3.2 9.2H7.2a.4.4 0 01-.4-.4V8.8a.4.4 0 01.8 0v2.6h1.2a.4.4 0 010 .8zm1.6-.4a.4.4 0 01-.8 0V8.8a.4.4 0 01.8 0v3zm3.2.4h-1.6a.4.4 0 01-.4-.4V8.8a.4.4 0 01.8 0v2.6h1.2a.4.4 0 010 .8zm2.4 0h-1.6a.4.4 0 01-.4-.4V8.8a.4.4 0 01.4-.4h1.6a.4.4 0 010 .8h-1.2v.6h1.2a.4.4 0 010 .8h-1.2v.6H16a.4.4 0 010 .8z"));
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
