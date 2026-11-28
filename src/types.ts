import type { PDFDocumentProxy } from "pdfjs-dist";
import type { SourceInfo } from "./api";

export type Tool = "select" | "text" | "check" | "redact";

export interface Annotation {
  id: string;
  type: "text" | "check";
  x: number;
  y: number;
  text: string;
  size: number;
  color: string;
  font: string;
}

export interface RedactRect {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface RasterPage {
  dataUrl: string;
  widthPt: number;
  heightPt: number;
}

export interface PageModel {
  id: string;
  sourceId: string;
  pageIndex: number;
  rotation: number;
  annotations: Annotation[];
  redactions: RedactRect[];
  raster?: RasterPage;
}

export interface SourceModel extends SourceInfo {
  doc?: PDFDocumentProxy;
}

export interface Size {
  width: number;
  height: number;
}

export function uid(): string {
  if ("randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
