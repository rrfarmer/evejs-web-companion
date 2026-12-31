export type RGBA = readonly [number, number, number, number];
export const hex = (h: string, a = 1): RGBA => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255, a];

const images = new Map<string, Promise<HTMLImageElement>>();
export function loadImage(url: string): Promise<HTMLImageElement> {
  let p = images.get(url);
  if (!p) {
    p = new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`texture ${url}`));
      img.src = url;
    });
    images.set(url, p);
  }
  return p;
}

/** A texture drawn at w x h device pixels for the HUD's canvas layers. */
export function texturePixels(img: CanvasImageSource, w: number, h: number): ImageData {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

// Restoring a 2D context gives it an empty bitmap. The HUD is mostly static,
// so unchanged pixels may never get painted again by a normal flight update.
export function spritePixels(pixels: ImageData): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = pixels.width;
  canvas.height = pixels.height;
  const ctx = canvas.getContext("2d")!;
  const paint = () => ctx.putImageData(pixels, 0, 0);
  canvas.addEventListener("contextrestored", paint);
  paint();
  return canvas;
}

/** A sprite's colour: TR2_SFX_COPY / MODULATE with a colour multiply the texture by it, alpha included. */
export function tinted(img: HTMLImageElement, color: RGBA, w = img.naturalWidth, h = img.naturalHeight): HTMLCanvasElement {
  const d = texturePixels(img, w, h);
  const p = d.data;
  for (let i = 0; i < p.length; i += 4) {
    p[i] = p[i]! * color[0]; p[i + 1] = p[i + 1]! * color[1]; p[i + 2] = p[i + 2]! * color[2]; p[i + 3] = p[i + 3]! * color[3];
  }
  return spritePixels(d);
}
