import * as pdfjsLib from "pdfjs-dist";
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { Annotation, PageModel, RedactRect, Size } from "./types";

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

export { pdfjsLib };
export type { PDFDocumentProxy, PDFPageProxy, RenderTask };

export async function openPdf(bytes: ArrayBuffer): Promise<PDFDocumentProxy> {
  const task = pdfjsLib.getDocument({
    data: new Uint8Array(bytes),
    cMapUrl: "/pdfjs/cmaps/",
    cMapPacked: true,
    standardFontDataUrl: "/pdfjs/standard_fonts/",
    useSystemFonts: true,
    isEvalSupported: false,
  });
  return task.promise;
}

export function displaySize(page: PageModel, base: Size): Size {
  if (page.raster) {
    return { width: page.raster.widthPt, height: page.raster.heightPt };
  }
  return page.rotation % 180 === 0
    ? { width: base.width, height: base.height }
    : { width: base.height, height: base.width };
}

export function rotationOf(page: PageModel, baseRotation: number): number {
  return page.rotation ?? baseRotation;
}

export async function renderPage(
  doc: PDFDocumentProxy,
  pageIndex: number,
  rotation: number,
  scale: number,
  canvas: HTMLCanvasElement,
  onTask?: (task: RenderTask) => void,
): Promise<{ width: number; height: number; cssWidth: number; cssHeight: number }> {
  const page = await doc.getPage(pageIndex + 1);
  const viewport = page.getViewport({ scale, rotation });
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  canvas.style.width = `${Math.floor(viewport.width)}px`;
  canvas.style.height = `${Math.floor(viewport.height)}px`;
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("Canvas is not available");
  context.save();
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  const task = page.render({ canvasContext: context, viewport, background: "#ffffff" });
  onTask?.(task);
  await task.promise;
  context.restore();
  page.cleanup();
  return {
    width: viewport.width,
    height: viewport.height,
    cssWidth: viewport.width / scale,
    cssHeight: viewport.height / scale,
  };
}

export async function renderThumb(
  doc: PDFDocumentProxy,
  pageIndex: number,
  rotation: number,
  targetWidth = 150,
): Promise<{ dataUrl: string; width: number; height: number }> {
  const page = await doc.getPage(pageIndex + 1);
  const base = page.getViewport({ scale: 1, rotation });
  const scale = targetWidth / base.width;
  const viewport = page.getViewport({ scale, rotation });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("Canvas is not available");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: context, viewport, background: "#ffffff" }).promise;
  const dataUrl = canvas.toDataURL("image/jpeg", 0.84);
  page.cleanup();
  return { dataUrl, width: canvas.width, height: canvas.height };
}

export async function renderPageBitmap(
  doc: PDFDocumentProxy | undefined,
  page: PageModel,
  size: Size,
  maxPixels = 20_000_000,
): Promise<HTMLCanvasElement> {
  const ratio = Math.min(2.2, Math.sqrt(maxPixels / Math.max(1, size.width * size.height)));
  const scale = Math.max(1, ratio);
  const width = Math.max(1, Math.floor(size.width * scale));
  const height = Math.max(1, Math.floor(size.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("Canvas is not available");

  if (page.raster) {
    const image = await loadImage(page.raster.dataUrl);
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
  } else {
    if (!doc) throw new Error("Document is still loading");
    const pdfPage = await doc.getPage(page.pageIndex + 1);
    const viewport = pdfPage.getViewport({ scale, rotation: page.rotation });
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    await pdfPage.render({ canvasContext: context, viewport, background: "#ffffff" }).promise;
    pdfPage.cleanup();
  }

  if (page.redactions.length) {
    context.fillStyle = "#0b0c0d";
    for (const rect of page.redactions) {
      context.fillRect(rect.x * width, rect.y * height, rect.w * width, rect.h * height);
    }
  }
  return canvas;
}

export function drawAnnotations(
  context: CanvasRenderingContext2D,
  annotations: Annotation[],
  width: number,
  height: number,
  scale: number,
): void {
  context.clearRect(0, 0, width, height);
  for (const annot of annotations) {
    if (annot.type === "text") {
      const fontSize = annot.size * scale;
      context.save();
      context.fillStyle = annot.color;
      context.textBaseline = "top";
      context.font = `500 ${fontSize}px "${annot.font || "Segoe UI"}", "Segoe UI", Arial, sans-serif`;
      const lineHeight = fontSize * 1.18;
      const lines = annot.text.split("\n");
      lines.forEach((line, index) => {
        context.fillText(line, annot.x * width, annot.y * height + index * lineHeight);
      });
      context.restore();
    } else {
      const size = annot.size * scale;
      const x = annot.x * width;
      const y = annot.y * height;
      context.save();
      context.translate(x, y);
      context.strokeStyle = annot.color;
      context.lineWidth = size * 0.12;
      context.lineCap = "round";
      context.lineJoin = "round";
      const unit = size / 24;
      context.beginPath();
      context.moveTo(4.5 * unit, 12.5 * unit);
      context.lineTo(9.1 * unit, 17.1 * unit);
      context.lineTo(19.5 * unit, 6.8 * unit);
      context.stroke();
      context.restore();
    }
  }
}

export function makeOverlayPng(
  annotations: Annotation[],
  size: Size,
  maxPixels = 20_000_000,
): string {
  const ratio = Math.min(2.5, Math.sqrt(maxPixels / Math.max(1, size.width * size.height)));
  const scale = Math.max(1, ratio);
  const width = Math.max(1, Math.floor(size.width * scale));
  const height = Math.max(1, Math.floor(size.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is not available");
  drawAnnotations(context, annotations, width, height, scale);
  return canvas.toDataURL("image/png");
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not load page image"));
    image.src = src;
  });
}

export function redactionBoxes(page: PageModel, width: number, height: number): RedactRect[] {
  return page.redactions.map((rect) => ({
    ...rect,
    x: rect.x * width,
    y: rect.y * height,
    w: rect.w * width,
    h: rect.h * height,
  }));
}
