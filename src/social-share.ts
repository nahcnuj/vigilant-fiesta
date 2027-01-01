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

  // Icons: inline SVG shapes (LINE uses the official LINE brand icon).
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
  // Official LINE Brand Icon (RGB) from https://www.line.me/en/logo
  // (https://www.line.me/static/logo/ai/LINE_Brand_icon_RGB.ai): the white
  // speech bubble and "LINE" letter cutouts scaled from the official icon.
  // The #06c755 button background supplies the green square and shows through
  // the cutout letters, reproducing the official icon.
  setIconButton(lineBtn, "LINEで送る", svgIcon("M24 10.12C24 4.75 18.62 0.38 12 0.38C5.38 0.38 0 4.75 0 10.12C0 14.93 4.27 18.96 10.04 19.73C10.43 19.81 10.96 19.98 11.09 20.32C11.21 20.62 11.17 21.1 11.13 21.4C11.13 21.4 10.99 22.25 10.96 22.43C10.91 22.73 10.72 23.62 12 23.08C13.28 22.54 18.91 19.01 21.43 16.11L21.43 16.11C23.17 14.2 24 12.27 24 10.12M20.01 13.22L16.64 13.22L16.64 13.22C16.51 13.22 16.41 13.12 16.41 12.99L16.41 12.99L16.41 12.99L16.41 7.76L16.41 7.76L16.41 7.75C16.41 7.63 16.51 7.53 16.64 7.53L16.64 7.53L20.01 7.53C20.13 7.53 20.24 7.63 20.24 7.75L20.24 8.61C20.24 8.73 20.13 8.83 20.01 8.83L17.72 8.83L17.72 9.72L20.01 9.72C20.13 9.72 20.24 9.82 20.24 9.95L20.24 10.8C20.24 10.93 20.13 11.03 20.01 11.03L17.72 11.03L17.72 11.91L20.01 11.91C20.13 11.91 20.24 12.01 20.24 12.14L20.24 12.99C20.24 13.12 20.13 13.22 20.01 13.22M7.54 13.22L4.17 13.22L4.17 13.22C4.04 13.22 3.94 13.12 3.94 12.99L3.94 12.99L3.94 12.99L3.94 7.75C3.94 7.63 4.04 7.53 4.17 7.53L5.02 7.53C5.14 7.53 5.25 7.63 5.25 7.75L5.25 11.91L7.54 11.91C7.66 11.91 7.77 12.01 7.77 12.14L7.77 12.99C7.77 13.12 7.66 13.22 7.54 13.22ZM9.57 7.53C9.69 7.53 9.8 7.63 9.8 7.75L9.8 12.99C9.8 13.12 9.69 13.22 9.57 13.22L8.72 13.22C8.59 13.22 8.49 13.12 8.49 12.99L8.49 7.75C8.49 7.63 8.59 7.53 8.72 7.53L9.57 7.53ZM15.36 7.53C15.49 7.53 15.59 7.63 15.59 7.75L15.59 12.99C15.59 13.12 15.49 13.22 15.36 13.22L14.51 13.22C14.49 13.22 14.47 13.22 14.45 13.21C14.45 13.21 14.45 13.21 14.45 13.21C14.45 13.21 14.44 13.21 14.44 13.21C14.43 13.21 14.43 13.21 14.43 13.2C14.42 13.2 14.42 13.2 14.42 13.2C14.41 13.2 14.41 13.2 14.4 13.19C14.4 13.19 14.4 13.19 14.4 13.19C14.39 13.19 14.39 13.18 14.38 13.18C14.38 13.18 14.38 13.18 14.38 13.18C14.36 13.16 14.34 13.14 14.32 13.12L11.92 9.88L11.92 12.99C11.92 13.12 11.82 13.22 11.69 13.22L10.84 13.22C10.72 13.22 10.61 13.12 10.61 12.99L10.61 7.75C10.61 7.63 10.72 7.53 10.84 7.53L11.69 7.53C11.69 7.53 11.7 7.53 11.7 7.53C11.7 7.53 11.71 7.53 11.71 7.53C11.71 7.53 11.72 7.53 11.72 7.53C11.72 7.53 11.73 7.53 11.73 7.53C11.74 7.53 11.74 7.53 11.74 7.53C11.75 7.53 11.75 7.53 11.75 7.53C11.76 7.54 11.76 7.54 11.77 7.54C11.77 7.54 11.77 7.54 11.78 7.54C11.78 7.54 11.78 7.54 11.79 7.55C11.79 7.55 11.79 7.55 11.8 7.55C11.8 7.55 11.8 7.55 11.81 7.56C11.81 7.56 11.81 7.56 11.81 7.56C11.82 7.57 11.82 7.57 11.83 7.57L11.83 7.58C11.84 7.58 11.84 7.58 11.85 7.58L11.85 7.59C11.86 7.59 11.86 7.6 11.86 7.6C11.87 7.6 11.87 7.61 11.87 7.61C11.87 7.61 11.88 7.62 11.88 7.63L14.28 10.87L14.28 7.75C14.28 7.63 14.38 7.53 14.51 7.53L15.36 7.53Z"));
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
