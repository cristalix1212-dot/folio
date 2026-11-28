import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";

export interface PageInfo {
  width: number;
  height: number;
  rotation: number;
}

export interface SourceInfo {
  id: string;
  name: string;
  path: string;
  size: number;
  pageCount: number;
  pages: PageInfo[];
}

export interface InspectIssue {
  path: string;
  message: string;
}

export interface InspectResult {
  sources: SourceInfo[];
  issues: InspectIssue[];
}

export interface PageSpec {
  sourceId: string;
  pageIndex: number;
  rotation: number;
  rasterPng?: string;
  rasterWidth?: number;
  rasterHeight?: number;
  overlayPng?: string;
}

export interface SaveSpec {
  pages: PageSpec[];
}

export interface SaveResult {
  path: string;
  size: number;
}

export interface PreviewInfo {
  token: string;
  size: number;
}

export const isTauri = Boolean((window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__);

const MOCK_SAMPLE = "sample.pdf";

const mockState = {
  token: 0,
  originalSize: 0,
};

async function mockInspect(paths: string[]): Promise<InspectResult> {
  const response = await fetch(`/${MOCK_SAMPLE}`);
  const bytes = await response.arrayBuffer();
  mockState.originalSize = bytes.byteLength;
  const name = paths[0]?.split(/[\\/]/).pop() || "Sample report.pdf";
  return {
    sources: [
      {
        id: "mock-source",
        name,
        path: paths[0] || "C:\\Users\\you\\Documents\\Sample report.pdf",
        size: bytes.byteLength,
        pageCount: 3,
        pages: [
          { width: 595, height: 842, rotation: 0 },
          { width: 595, height: 842, rotation: 0 },
          { width: 595, height: 842, rotation: 0 },
        ],
      },
    ],
    issues: [],
  };
}

function download(bytes: Uint8Array, filename: string) {
  const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function forceQuit(): Promise<void> {
  if (!isTauri) {
    window.close();
    return;
  }
  await invoke("force_quit");
}

export async function inspectPdfs(paths: string[]): Promise<InspectResult> {
  if (!isTauri) return mockInspect(paths);
  return invoke<InspectResult>("inspect_pdfs", { paths });
}

export async function readSource(id: string): Promise<ArrayBuffer> {
  if (!isTauri) {
    const response = await fetch(`/${MOCK_SAMPLE}`);
    return response.arrayBuffer();
  }
  return invoke<ArrayBuffer>("read_source", { id });
}

export async function saveDocument(spec: SaveSpec, dest: string): Promise<SaveResult> {
  if (!isTauri) {
    const bytes = await fetch(`/${MOCK_SAMPLE}`).then((response) => response.arrayBuffer());
    download(new Uint8Array(bytes), dest.split(/[\\/]/).pop() || "document.pdf");
    return { path: dest, size: bytes.byteLength };
  }
  return invoke<SaveResult>("save_document", { spec, dest });
}

export async function assemblePreview(spec: SaveSpec): Promise<PreviewInfo> {
  if (!isTauri) {
    mockState.token += 1;
    return { token: `mock-${mockState.token}`, size: mockState.originalSize || 1_240_000 };
  }
  return invoke<PreviewInfo>("assemble_preview", { spec });
}

export async function compressPreview(token: string, quality: number, maxDim: number): Promise<PreviewInfo> {
  if (!isTauri) {
    await new Promise((resolve) => setTimeout(resolve, 420));
    mockState.token += 1;
    const base = mockState.originalSize || 1_240_000;
    const size = Math.min(base, Math.max(45_000, Math.round(base * (0.32 + quality / 260) * (maxDim ? 0.82 : 1))));
    return { token: `mock-${mockState.token}`, size };
  }
  return invoke<PreviewInfo>("compress_preview", { token, quality, maxDim });
}

export async function savePreview(token: string, dest: string): Promise<SaveResult> {
  if (!isTauri) {
    const bytes = await fetch(`/${MOCK_SAMPLE}`).then((response) => response.arrayBuffer());
    download(new Uint8Array(bytes), dest.split(/[\\/]/).pop() || "document.pdf");
    return { path: dest, size: bytes.byteLength };
  }
  return invoke<SaveResult>("save_preview", { token, dest });
}

export async function startupFile(): Promise<string | null> {
  if (!isTauri) return null;
  return invoke<string | null>("startup_file");
}

export async function pickPdfs(): Promise<string[]> {
  if (!isTauri) return [MOCK_SAMPLE];
  const result = await open({
    multiple: true,
    directory: false,
    title: "PDF",
    filters: [{ name: "PDF", extensions: ["pdf"] }],
  });
  if (!result) return [];
  return Array.isArray(result) ? result : [result];
}

export async function pickSavePath(defaultName: string): Promise<string | null> {
  if (!isTauri) return defaultName;
  return save({
    defaultPath: defaultName,
    filters: [{ name: "PDF", extensions: ["pdf"] }],
  });
}

export async function pickFolder(): Promise<string | null> {
  if (!isTauri) return "C:\\Users\\you\\Documents";
  const result = await open({ directory: true, multiple: false });
  return typeof result === "string" ? result : null;
}
