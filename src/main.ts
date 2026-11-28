import { getCurrentWindow } from "@tauri-apps/api/window";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import * as api from "./api";
import {
  displaySize as pdfDisplaySize,
  makeOverlayPng,
  openPdf,
  renderPage,
  renderPageBitmap,
  renderThumb,
  type PDFDocumentProxy,
  type RenderTask,
} from "./pdf";
import { detectLang, formatBytes, getLang, setLang, t, type Lang } from "./i18n";
import { uid, type Annotation, type PageModel, type RasterPage, type RedactRect, type Size, type SourceModel, type Tool } from "./types";

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const q = <T extends Element = Element>(selector: string, root: ParentNode = document): T => root.querySelector(selector) as T;

const dom = {
  empty: $("empty"),
  workspace: $("workspace"),
  docTitle: $("doc-title"),
  themeBtn: $("theme-btn"),
  winMin: $("win-min"),
  winMax: $("win-max"),
  winClose: $("win-close"),
  openBtn: $<HTMLButtonElement>("open-btn"),
  saveBtn: $<HTMLButtonElement>("save-btn"),
  undoBtn: $<HTMLButtonElement>("undo-btn"),
  redoBtn: $<HTMLButtonElement>("redo-btn"),
  compressBtn: $<HTMLButtonElement>("compress-btn"),
  moreBtn: $("more-btn"),
  pageList: $("page-list"),
  pageCount: $("page-count"),
  addFileBtn: $<HTMLButtonElement>("add-file-btn"),
  railAddBtn: $<HTMLButtonElement>("rail-add-btn"),
  railPageBtn: $<HTMLButtonElement>("rail-page-btn"),
  emptyOpen: $<HTMLButtonElement>("empty-open"),
  emptyNew: $<HTMLButtonElement>("empty-new"),
  stageScroll: $("stage-scroll"),
  pageShadow: $("page-shadow"),
  pageCanvas: $<HTMLCanvasElement>("page-canvas"),
  pageRaster: $<HTMLImageElement>("page-raster"),
  pageOverlays: $("page-overlays"),
  redactLayer: $("redact-layer"),
  pageLoading: $("page-loading"),
  zoomOut: $("zoom-out"),
  zoomIn: $("zoom-in"),
  zoomValue: $("zoom-value"),
  fitBtn: $("fit-btn"),
  prevPage: $<HTMLButtonElement>("prev-page"),
  nextPage: $<HTMLButtonElement>("next-page"),
  curPage: $("cur-page"),
  totalPages: $("total-pages"),
  statusLine: $("status-line"),
  optionsBar: $("options-bar"),
  optText: $("opt-text"),
  optCheck: $("opt-check"),
  optRedact: $("opt-redact"),
  optSelect: $("opt-select"),
  fontFamily: $<HTMLSelectElement>("font-family"),
  fontSizeInput: $<HTMLInputElement>("font-size-input"),
  snapLines: $<HTMLInputElement>("snap-lines"),
  checkSizeInput: $<HTMLInputElement>("check-size-input"),
  fontDown: $<HTMLButtonElement>("font-down"),
  fontUp: $<HTMLButtonElement>("font-up"),
  checkDown: $<HTMLButtonElement>("check-down"),
  checkUp: $<HTMLButtonElement>("check-up"),
  textColors: $("text-colors"),
  snapGuide: $("snap-guide"),
  applyRedact: $<HTMLButtonElement>("apply-redact"),
  clearRedact: $<HTMLButtonElement>("clear-redact"),
  moreMenu: $("more-menu"),
  menuNew: $("menu-new"),
  menuAddPage: $("menu-add-page"),
  menuSaveAs: $("menu-save-as"),
  menuExtract: $("menu-extract"),
  menuSplit: $("menu-split"),
  menuShortcuts: $("menu-shortcuts"),
  menuAbout: $("menu-about"),
  modalBackdrop: $("modal-backdrop"),
  modal: $("modal"),
  modalContent: $("modal-content"),
  modalActions: $("modal-actions"),
  modalClose: $("modal-close"),
  toasts: $("toasts"),
  dropOverlay: $("drop-overlay"),
  liveRegion: $("live-region"),
};

interface Snapshot {
  pages: PageModel[];
  currentId: string | null;
}

interface EditorHandle {
  el: HTMLElement;
  commit: () => void;
  cancel: () => void;
  setPoint?: (x: number, y: number) => void;
}

interface FormLine {
  y: number;
  x1: number;
  x2: number;
}

const state = {
  pages: [] as PageModel[],
  currentId: null as string | null,
  tool: "select" as Tool,
  selectedAnnotId: null as string | null,
  textSize: 14,
  textFont: "Segoe UI",
  textColor: "#17191F",
  snapToLines: true,
  checkSize: 18,
  zoom: 1,
  zoomMode: "fit" as "fit" | "custom",
  fitScale: 1,
  cssWidth: 0,
  cssHeight: 0,
  dirty: false,
  busy: false,
  savePath: null as string | null,
  fileSize: 0,
  theme: "light" as "light" | "dark",
  lang: "ru" as Lang,
};

const sources = new Map<string, SourceModel>();
const docs = new Map<string, PDFDocumentProxy>();
const thumbCache = new Map<string, string>();
const rasterThumbCache = new Map<string, string>();
let undoStack: Snapshot[] = [];
let redoStack: Snapshot[] = [];
let renderSerial = 0;
let activeRenderTask: RenderTask | null = null;
let openSerial = 0;
let editor: EditorHandle | null = null;
let lastAnnotPress: { id: string; time: number } = { id: "", time: 0 };
let dragPageId: string | null = null;
let dropBefore = true;
let suppressClick = false;
let modalEpoch = 0;
let modalOnClose: (() => void) | null = null;
let thumbObserver: IntersectionObserver | null = null;
const thumbQueue: { pageId: string; el: HTMLElement }[] = [];
let thumbRunning = 0;
let resizeTimer = 0;
let closingAllowed = false;
let closeAfterSave = false;
let snapGuideTimer = 0;
let textClickSerial = 0;
const lineCache = new Map<string, Promise<FormLine[]>>();
const BLANK_SOURCE = "__blank";
let blankRasterCache: RasterPage | null = null;

const dpr = () => Math.min(window.devicePixelRatio || 1, 2);
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const isTauri = api.isTauri;

const busyBar = document.createElement("div");
busyBar.className = "busy-bar";
document.body.append(busyBar);

/* ------------------------------------------------------------------ */
/* basics                                                              */
/* ------------------------------------------------------------------ */

function initTheme(): void {
  const stored = localStorage.getItem("folio-theme");
  const theme =
    stored === "light" || stored === "dark"
      ? stored
      : window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light";
  applyTheme(theme);
}

function applyTheme(theme: "light" | "dark"): void {
  state.theme = theme;
  document.documentElement.dataset.theme = theme;
  localStorage.setItem("folio-theme", theme);
}

function initLanguage(): void {
  const stored = localStorage.getItem("folio-lang");
  const lang: Lang = stored === "ru" || stored === "en" ? stored : detectLang();
  state.lang = lang;
  setLang(lang);
  updateLangButtons();
}

function updateLangButtons(): void {
  document.querySelectorAll<HTMLElement>(".lang-opt").forEach((button) => {
    button.classList.toggle("active", button.dataset.lang === state.lang);
  });
}

function updateI18n(lang?: Lang): void {
  if (lang) {
    state.lang = lang;
    setLang(lang);
  } else {
    state.lang = getLang();
    setLang(state.lang);
  }
  updateLangButtons();
  renderRail();
  updateChrome();
  if (state.pages.length) void renderCurrent();
}

function setBusy(busy: boolean): void {
  state.busy = busy;
  updateOptions();
  busyBar.classList.toggle("on", busy);
  busyBar.style.width = busy ? "55%" : "0%";
  dom.saveBtn.disabled = busy || state.pages.length === 0;
  dom.compressBtn.disabled = busy || state.pages.length === 0;
  dom.openBtn.disabled = busy;
  dom.emptyOpen.disabled = busy;
  dom.emptyNew.disabled = busy;
  dom.railPageBtn.disabled = busy || state.pages.length === 0;
  dom.undoBtn.disabled = busy || undoStack.length === 0;
  dom.redoBtn.disabled = busy || redoStack.length === 0;
}

function currentPage(): PageModel | undefined {
  return state.pages.find((page) => page.id === state.currentId);
}

function baseSize(page: PageModel): Size {
  const source = sources.get(page.sourceId);
  const info = source?.pages[page.pageIndex];
  return info ? { width: info.width, height: info.height } : { width: 612, height: 792 };
}

function pageSize(page: PageModel): Size {
  return pdfDisplaySize(page, baseSize(page));
}

function blankRaster(): RasterPage {
  if (blankRasterCache) return blankRasterCache;
  const canvas = document.createElement("canvas");
  canvas.width = 1190;
  canvas.height = 1684;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is not available");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  blankRasterCache = {
    dataUrl: canvas.toDataURL("image/png"),
    widthPt: 595,
    heightPt: 842,
  };
  return blankRasterCache;
}

function makeBlankPage(): PageModel {
  return {
    id: uid(),
    sourceId: BLANK_SOURCE,
    pageIndex: 0,
    rotation: 0,
    annotations: [],
    redactions: [],
    raster: { ...blankRaster() },
  };
}

function primaryName(): string {
  if (sources.size > 1) return t("doc.combined", { count: sources.size });
  const first = state.pages[0] ? sources.get(state.pages[0].sourceId) : undefined;
  if (first) return first.name;
  if (state.savePath) return state.savePath.split(/[\\/]/).pop() || "document.pdf";
  if (state.pages.length && state.pages.every((page) => page.sourceId === BLANK_SOURCE)) return t("doc.new");
  return "PDF";
}

function sourceName(page: PageModel): string {
  if (page.sourceId === BLANK_SOURCE) return t("doc.new");
  return sources.get(page.sourceId)?.name || "PDF";
}

function updateDocTitle(): void {
  if (!state.pages.length) {
    dom.docTitle.textContent = "";
    document.title = "Folio";
    return;
  }
  dom.docTitle.textContent = "";
  dom.docTitle.append(document.createTextNode(primaryName()));
  if (state.dirty) {
    const dot = document.createElement("span");
    dot.className = "dirty-dot";
    dom.docTitle.append(dot);
  }
  document.title = `${primaryName()} — Folio`;
}

function updateChrome(): void {
  const hasPages = state.pages.length > 0;
  dom.empty.hidden = hasPages;
  dom.workspace.hidden = !hasPages;
  dom.pageCount.textContent = String(state.pages.length);
  dom.totalPages.textContent = String(state.pages.length);
  const index = currentPage() ? state.pages.indexOf(currentPage()!) : 0;
  dom.curPage.textContent = String(hasPages ? index + 1 : 0);
  dom.zoomValue.textContent = `${Math.round(state.zoom * 100)}%`;
  dom.saveBtn.disabled = state.busy || !hasPages;
  dom.compressBtn.disabled = state.busy || !hasPages;
  dom.undoBtn.disabled = state.busy || undoStack.length === 0;
  dom.redoBtn.disabled = state.busy || redoStack.length === 0;
  dom.addFileBtn.disabled = state.busy;
  dom.railAddBtn.disabled = state.busy;
  dom.railPageBtn.disabled = state.busy || !hasPages;
  dom.prevPage.disabled = !hasPages || index <= 0;
  dom.nextPage.disabled = !hasPages || index >= state.pages.length - 1;
  updateDocTitle();
  updateOptions();
  updateStatus();
}

function updateStatus(): void {
  if (!state.pages.length) {
    dom.statusLine.textContent = "";
    return;
  }
  const name = state.savePath ? state.savePath.split(/[\\/]/).pop() : primaryName();
  const bits = [name, formatBytes(state.fileSize)];
  if (state.dirty) bits.push(t("status.modified"));
  else bits.push(t("status.local"));
  dom.statusLine.textContent = bits.join(" · ");
}

function announce(message: string): void {
  dom.liveRegion.textContent = message;
}

/* ------------------------------------------------------------------ */
/* toasts                                                              */
/* ------------------------------------------------------------------ */

function showToast(
  message: string,
  options: { error?: boolean; action?: string; onAction?: () => void } = {},
): void {
  while (dom.toasts.children.length >= 3) dom.toasts.firstElementChild?.remove();
  const toast = document.createElement("div");
  toast.className = `toast${options.error ? " error" : ""}`;
  const icon = document.createElement("svg");
  icon.innerHTML = `<use href="#i-${options.error ? "alert" : "check"}"/>`;
  toast.append(icon);
  const text = document.createElement("span");
  text.textContent = message;
  toast.append(text);
  if (options.action && options.onAction) {
    const action = document.createElement("button");
    action.className = "toast-action";
    action.textContent = options.action;
    action.addEventListener("click", () => {
      options.onAction?.();
      removeToast(toast);
    });
    toast.append(action);
  }
  dom.toasts.append(toast);
  window.setTimeout(() => removeToast(toast), options.error ? 6500 : 4000);
}

function removeToast(toast: HTMLElement): void {
  if (!toast.isConnected) return;
  toast.classList.add("leaving");
  window.setTimeout(() => toast.remove(), 200);
}

function showError(error: unknown): void {
  const message = describeError(error);
  showToast(t("toast.error", { error: message }), { error: true });
}

function describeError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  if (/password/i.test(raw)) return t("toast.encrypted");
  if (/not a PDF|invalid pdf|no pages/i.test(raw)) return t("error.invalidPdf");
  return raw.replace(/^Error:\s*/i, "").slice(0, 180) || t("error.generic");
}

/* ------------------------------------------------------------------ */
/* history                                                             */
/* ------------------------------------------------------------------ */

function snapshot(): Snapshot {
  return {
    pages: state.pages.map((page) => ({
      ...page,
      annotations: page.annotations.map((annot) => ({ ...annot })),
      redactions: page.redactions.map((rect) => ({ ...rect })),
      raster: page.raster ? { ...page.raster } : undefined,
    })),
    currentId: state.currentId,
  };
}

function pushSnapshot(snap: Snapshot = snapshot()): void {
  undoStack.push(snap);
  if (undoStack.length > 30) undoStack.shift();
  redoStack = [];
  updateChrome();
}

function restoreSnapshot(snap: Snapshot): void {
  closeEditor(false);
  state.pages = snap.pages.map((page) => ({
    ...page,
    annotations: page.annotations.map((annot) => ({ ...annot })),
    redactions: page.redactions.map((rect) => ({ ...rect })),
    raster: page.raster ? { ...page.raster } : undefined,
  }));
  state.currentId = snap.currentId && state.pages.some((page) => page.id === snap.currentId)
    ? snap.currentId
    : state.pages[0]?.id ?? null;
  state.selectedAnnotId = null;
  state.dirty = true;
  renderRail();
  updateChrome();
  void renderCurrent();
}

function undo(): void {
  if (!undoStack.length || state.busy) return;
  closeEditor(false);
  redoStack.push(snapshot());
  restoreSnapshot(undoStack.pop()!);
  announce(t("action.undo"));
}

function redo(): void {
  if (!redoStack.length || state.busy) return;
  closeEditor(false);
  undoStack.push(snapshot());
  restoreSnapshot(redoStack.pop()!);
  announce(t("action.redo"));
}

function clearHistory(): void {
  undoStack = [];
  redoStack = [];
}

function markDirty(): void {
  state.dirty = true;
  updateChrome();
}

/* ------------------------------------------------------------------ */
/* source loading                                                      */
/* ------------------------------------------------------------------ */

async function destroyDocs(): Promise<void> {
  activeRenderTask?.cancel();
  activeRenderTask = null;
  const pending = [...docs.values()];
  docs.clear();
  await Promise.allSettled(pending.map((doc) => doc.destroy()));
}

async function ensureDoc(sourceId: string): Promise<PDFDocumentProxy> {
  const existing = docs.get(sourceId);
  if (existing) return existing;
  const source = sources.get(sourceId);
  if (!source) throw new Error("Source is not available");
  const bytes = await api.readSource(source.id);
  const doc = await openPdf(bytes);
  docs.set(sourceId, doc);
  source.doc = doc;
  return doc;
}

async function loadPaths(
  paths: string[],
  append: boolean,
  options: { silent?: boolean; focusIndex?: number } = {},
): Promise<void> {
  if (!paths.length) return;
  const serial = ++openSerial;
  setBusy(true);
  if (!append) dom.emptyOpen.classList.add("is-loading");

  try {
    const result = await api.inspectPdfs(paths);
    if (serial !== openSerial) return;

    for (const issue of result.issues) {
      const name = issue.path.split(/[\\/]/).pop() || issue.path;
      showToast(`${name}: ${describeError(issue.message)}`, { error: true });
    }
    if (!result.sources.length) {
      if (!result.issues.length) showToast(t("toast.openError"), { error: true });
      return;
    }

    const loaded: { info: api.SourceInfo; doc: PDFDocumentProxy }[] = [];
    for (const info of result.sources) {
      try {
        const bytes = await api.readSource(info.id);
        const doc = await openPdf(bytes);
        if (serial !== openSerial) {
          void doc.destroy();
          return;
        }
        loaded.push({ info, doc });
      } catch (error) {
        showToast(`${info.name}: ${describeError(error)}`, { error: true });
      }
    }
    if (!loaded.length) return;

    if (!append) {
      await destroyDocs();
      sources.clear();
      thumbCache.clear();
      rasterThumbCache.clear();
      lineCache.clear();
      state.pages = [];
      clearHistory();
    } else {
      pushSnapshot();
    }

    const newPages: PageModel[] = [];
    for (const { info, doc } of loaded) {
      const model: SourceModel = { ...info, doc };
      sources.set(info.id, model);
      docs.set(info.id, doc);
      info.pages.forEach((pageInfo, index) => {
        newPages.push({
          id: uid(),
          sourceId: info.id,
          pageIndex: index,
          rotation: pageInfo.rotation || 0,
          annotations: [],
          redactions: [],
        });
      });
    }

    if (append) {
      state.pages.push(...newPages);
      state.savePath = null;
      state.currentId = newPages[0]?.id ?? state.currentId;
      state.fileSize = [...sources.values()].reduce((sum, source) => sum + source.size, 0);
      markDirty();
      if (!options.silent) {
        showToast(t("toast.added", { count: newPages.length }));
      }
    } else {
      state.pages = newPages;
      state.savePath = loaded.length === 1 && !result.issues.length ? loaded[0].info.path : null;
      state.fileSize = loaded.reduce((sum, item) => sum + item.info.size, 0);
      state.currentId = newPages[options.focusIndex ?? 0]?.id ?? newPages[0]?.id ?? null;
      state.dirty = false;
      state.zoomMode = "fit";
      if (!options.silent) {
        showToast(t("toast.opened", { name: loaded[0].info.name }));
      }
    }

    state.selectedAnnotId = null;
    setTool("select");
    renderRail();
    updateChrome();
    await renderCurrent();
  } catch (error) {
    showError(error);
  } finally {
    if (serial === openSerial) setBusy(false);
    dom.emptyOpen.classList.remove("is-loading");
  }
}

async function pickAndOpen(append: boolean): Promise<void> {
  const paths = await api.pickPdfs();
  if (!paths.length) return;
  await loadPaths(paths, append);
}

async function createNewDocument(): Promise<void> {
  closeEditor(false);
  setBusy(true);
  try {
    await destroyDocs();
    sources.clear();
    docs.clear();
    thumbCache.clear();
    rasterThumbCache.clear();
    lineCache.clear();
    state.pages = [makeBlankPage()];
    state.currentId = state.pages[0].id;
    state.savePath = null;
    state.fileSize = 0;
    state.dirty = true;
    state.selectedAnnotId = null;
    state.zoomMode = "fit";
    clearHistory();
    setTool("select");
    renderRail();
    updateChrome();
    await renderCurrent();
    showToast(t("toast.newDoc"));
    announce(t("toast.newDoc"));
  } finally {
    setBusy(false);
  }
}

function requestNewDocument(): void {
  if (state.dirty && state.pages.length) {
    openModal(
      `<h2>${t("newdoc.title")}</h2><p class="modal-sub">${t("newdoc.sub")}</p>`,
      [
        { label: t("close.cancel"), onClick: closeModal },
        {
          label: t("newdoc.confirm"),
          primary: true,
          onClick: () => {
            closeModal();
            void createNewDocument();
          },
        },
      ],
    );
    return;
  }
  void createNewDocument();
}

function addBlankPage(): void {
  if (!state.pages.length) {
    void createNewDocument();
    return;
  }
  closeEditor(true);
  pushSnapshot();
  const page = makeBlankPage();
  const index = Math.max(0, state.pages.findIndex((item) => item.id === state.currentId));
  state.pages.splice(index + 1, 0, page);
  state.currentId = page.id;
  state.savePath = state.pages.every((item) => item.sourceId === BLANK_SOURCE) ? null : state.savePath;
  state.dirty = true;
  state.selectedAnnotId = null;
  renderRail();
  updateChrome();
  void renderCurrent();
  updateRailSelection();
  showToast(t("toast.pageAdded"), { action: t("toast.undo"), onAction: undo });
}

async function saveCurrent(forceAs = false): Promise<boolean> {
  if (!state.pages.length || state.busy) return false;
  if (editor) closeEditor(true);
  if (!state.dirty && state.savePath && !forceAs) {
    showToast(t("toast.noChanges"));
    return true;
  }

  let dest: string | null;
  if (forceAs || !state.savePath) {
    dest = await api.pickSavePath(defaultOutputPath(""));
    if (!dest) {
      closeAfterSave = false;
      return false;
    }
  } else {
    dest = state.savePath;
  }
  if (!dest) {
    closeAfterSave = false;
    return false;
  }
  if (!/\.pdf$/i.test(dest)) dest += ".pdf";

  setBusy(true);
  const saveText = dom.saveBtn.querySelector("span");
  const previousText = saveText?.textContent;
  if (saveText) saveText.textContent = t("modal.saving");
  let saved = false;
  try {
    const spec = await prepareSpec(state.pages);
    const result = await api.saveDocument(spec, dest);
    const index = Math.max(0, state.pages.findIndex((page) => page.id === state.currentId));
    await destroyDocs();
    sources.clear();
    docs.clear();
    thumbCache.clear();
    rasterThumbCache.clear();
    lineCache.clear();
    // Re-open the saved output so a second save cannot stamp annotations twice.
    await loadPaths([result.path], false, { silent: true, focusIndex: index });
    state.savePath = result.path;
    state.fileSize = result.size;
    state.dirty = false;
    updateChrome();
    showToast(t("toast.saved", { size: formatBytes(result.size) }));
    announce(t("toast.saved", { size: formatBytes(result.size) }));
    saved = true;
    if (closeAfterSave) {
      closeAfterSave = false;
      closingAllowed = true;
      void api.forceQuit().catch(() => undefined);
    }
  } catch (error) {
    closeAfterSave = false;
    showError(error);
  } finally {
    setBusy(false);
    if (saveText) saveText.textContent = previousText || t("action.save");
  }
  return saved;
}

function defaultOutputPath(suffix: string): string {
  const base = state.savePath
    ? state.savePath
    : state.pages[0]
      ? sourceName(state.pages[0])
      : "document.pdf";
  return base.replace(/\.pdf$/i, `${suffix}.pdf`);
}

/* ------------------------------------------------------------------ */
/* page rail                                                           */
/* ------------------------------------------------------------------ */

function renderRail(): void {
  thumbObserver?.disconnect();
  dom.pageList.innerHTML = "";
  if (!state.pages.length) return;

  const fragment = document.createDocumentFragment();
  state.pages.forEach((page, index) => {
    const size = pageSize(page);
    const thumb = document.createElement("div");
    thumb.className = `thumb${page.id === state.currentId ? " selected" : ""}`;
    thumb.dataset.pageId = page.id;
    thumb.draggable = true;
    thumb.tabIndex = 0;
    thumb.setAttribute("role", "button");
    thumb.setAttribute("aria-label", `${t("page.label", { number: index + 1 })}`);

    const holder = document.createElement("div");
    holder.className = "thumb-page";
    holder.style.aspectRatio = `${size.width} / ${size.height}`;
    const placeholder = document.createElement("div");
    placeholder.className = "thumb-placeholder";
    placeholder.style.aspectRatio = `${size.width} / ${size.height}`;
    holder.append(placeholder);

    const number = document.createElement("span");
    number.className = "thumb-num";
    number.textContent = String(index + 1);
    holder.append(number);

    const actions = document.createElement("div");
    actions.className = "thumb-actions";
    actions.innerHTML = `
      <button class="thumb-action" data-action="rotate" tabindex="-1" aria-label="${t("tooltip.rotatePage")}"><svg><use href="#i-rotate"/></svg></button>
      <button class="thumb-action del" data-action="delete" tabindex="-1" aria-label="${t("tooltip.deletePage")}"><svg><use href="#i-trash"/></svg></button>
    `;
    holder.append(actions);
    thumb.append(holder);
    fragment.append(thumb);
  });
  dom.pageList.append(fragment);

  thumbObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const el = entry.target as HTMLElement;
        const pageId = el.dataset.pageId;
        if (pageId) queueThumb(pageId, el);
      }
    },
    { root: dom.pageList, rootMargin: "240px 0px" },
  );
  dom.pageList.querySelectorAll<HTMLElement>(".thumb").forEach((el) => thumbObserver?.observe(el));
  updateChrome();
}

function updateRailSelection(): void {
  dom.pageList.querySelectorAll<HTMLElement>(".thumb").forEach((el) => {
    el.classList.toggle("selected", el.dataset.pageId === state.currentId);
  });
  const current = dom.pageList.querySelector<HTMLElement>(".thumb.selected");
  current?.scrollIntoView({ block: "nearest" });
}

function queueThumb(pageId: string, el: HTMLElement): void {
  if (el.dataset.queued === "1") return;
  el.dataset.queued = "1";
  thumbQueue.push({ pageId, el });
  void pumpThumbs();
}

async function pumpThumbs(): Promise<void> {
  if (thumbRunning >= 2) return;
  const task = thumbQueue.shift();
  if (!task) return;
  thumbRunning += 1;
  try {
    await paintThumb(task.pageId, task.el);
  } catch {
    task.el.dataset.queued = "0";
    task.el.dataset.loaded = "0";
  } finally {
    thumbRunning -= 1;
    void pumpThumbs();
  }
}

async function paintThumb(pageId: string, el: HTMLElement): Promise<void> {
  const page = state.pages.find((item) => item.id === pageId);
  if (!page || !el.isConnected) return;
  const holder = el.querySelector<HTMLElement>(".thumb-page");
  if (!holder || holder.querySelector("img")) return;

  let dataUrl: string;
  if (page.raster) {
    const key = page.id;
    dataUrl = rasterThumbCache.get(key) || (await rasterThumb(page.raster.dataUrl));
    rasterThumbCache.set(key, dataUrl);
  } else {
    const key = `${page.sourceId}:${page.pageIndex}:${page.rotation}`;
    dataUrl = thumbCache.get(key) || "";
    if (!dataUrl) {
      const doc = await ensureDoc(page.sourceId);
      const thumb = await renderThumb(doc, page.pageIndex, page.rotation, 152);
      dataUrl = thumb.dataUrl;
      thumbCache.set(key, dataUrl);
    }
  }
  if (!el.isConnected) return;
  const img = document.createElement("img");
  img.src = dataUrl;
  img.alt = "";
  img.draggable = false;
  holder.querySelector(".thumb-placeholder")?.remove();
  holder.append(img);
  el.dataset.loaded = "1";
}

function rasterThumb(dataUrl: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = 152;
      canvas.height = Math.max(1, Math.round((image.height / image.width) * 152));
      const context = canvas.getContext("2d");
      if (!context) {
        reject(new Error("Canvas is not available"));
        return;
      }
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", 0.82));
    };
    image.onerror = () => reject(new Error("Could not load page"));
    image.src = dataUrl;
  });
}

function selectPage(id: string): void {
  if (!state.pages.some((page) => page.id === id)) return;
  if (state.currentId === id) {
    updateRailSelection();
    return;
  }
  closeEditor(true);
  state.currentId = id;
  state.selectedAnnotId = null;
  updateRailSelection();
  updateChrome();
  dom.stageScroll.scrollTop = 0;
  void renderCurrent();
}

function stepPage(delta: number): void {
  const index = state.pages.findIndex((page) => page.id === state.currentId);
  const next = state.pages[clamp(index + delta, 0, state.pages.length - 1)];
  if (next) selectPage(next.id);
}

function deletePage(id: string): void {
  if (editor) closeEditor(true);
  if (state.pages.length <= 1) {
    showToast(t("toast.noPages"), { error: true });
    return;
  }
  const index = state.pages.findIndex((page) => page.id === id);
  if (index === -1) return;
  pushSnapshot();
  state.pages.splice(index, 1);
  const next = state.pages[Math.min(index, state.pages.length - 1)];
  state.currentId = next?.id ?? null;
  state.selectedAnnotId = null;
  state.dirty = true;
  renderRail();
  updateChrome();
  void renderCurrent();
  showToast(t("toast.deleted"), { action: t("toast.undo"), onAction: undo });
}

function movePage(fromId: string, toId: string, before: boolean): void {
  if (fromId === toId) return;
  const from = state.pages.findIndex((page) => page.id === fromId);
  const to = state.pages.findIndex((page) => page.id === toId);
  if (from === -1 || to === -1) return;
  pushSnapshot();
  const [page] = state.pages.splice(from, 1);
  let target = state.pages.findIndex((item) => item.id === toId);
  if (target === -1) target = state.pages.length;
  if (!before) target += 1;
  state.pages.splice(target, 0, page);
  state.dirty = true;
  renderRail();
  updateChrome();
}

async function rotatePageById(id: string): Promise<void> {
  const page = state.pages.find((item) => item.id === id);
  if (!page || state.busy) return;
  pushSnapshot();
  if (page.raster) {
    try {
      const rotated = await rotateRaster(page.raster);
      page.raster = rotated.raster;
      page.rotation = 0;
      page.annotations = page.annotations.map((annot) => ({
        ...annot,
        x: clamp(1 - annot.y, 0, 1),
        y: clamp(annot.x, 0, 1),
      }));
      rasterThumbCache.delete(page.id);
      lineCache.delete(page.id);
    } catch (error) {
      undoStack.pop();
      showError(error);
      return;
    }
  } else {
    page.rotation = (page.rotation + 90) % 360;
  }
  lineCache.delete(page.id);
  state.dirty = true;
  renderRail();
  updateChrome();
  if (page.id === state.currentId) await renderCurrent();
}

function rotateRaster(raster: RasterPage): Promise<{ raster: RasterPage }> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = image.height;
      canvas.height = image.width;
      const context = canvas.getContext("2d");
      if (!context) {
        reject(new Error("Canvas is not available"));
        return;
      }
      context.translate(canvas.width, 0);
      context.rotate(Math.PI / 2);
      context.drawImage(image, 0, 0);
      resolve({
        raster: {
          dataUrl: canvas.toDataURL("image/png"),
          widthPt: raster.heightPt,
          heightPt: raster.widthPt,
        },
      });
    };
    image.onerror = () => reject(new Error("Could not rotate page"));
    image.src = raster.dataUrl;
  });
}

/* ------------------------------------------------------------------ */
/* main canvas                                                         */
/* ------------------------------------------------------------------ */

function computeFit(size: Size): number {
  const availableWidth = Math.max(240, dom.stageScroll.clientWidth - 100);
  const availableHeight = Math.max(320, dom.stageScroll.clientHeight - 100);
  return clamp(Math.min(availableWidth / size.width, availableHeight / size.height), 0.18, 3);
}

async function renderCurrent(): Promise<void> {
  const serial = ++renderSerial;
  activeRenderTask?.cancel();
  activeRenderTask = null;
  const page = currentPage();
  if (!page) {
    dom.pageOverlays.innerHTML = "";
    dom.redactLayer.innerHTML = "";
    updateChrome();
    return;
  }

  const size = pageSize(page);
  const fit = computeFit(size);
  state.fitScale = fit;
  const zoom = state.zoomMode === "fit" ? fit : state.zoom;
  state.zoom = zoom;
  const cssWidth = Math.max(1, Math.round(size.width * zoom));
  const cssHeight = Math.max(1, Math.round(size.height * zoom));
  state.cssWidth = cssWidth;
  state.cssHeight = cssHeight;

  dom.pageShadow.style.width = `${cssWidth}px`;
  dom.pageShadow.style.height = `${cssHeight}px`;
  dom.pageOverlays.style.width = `${cssWidth}px`;
  dom.pageOverlays.style.height = `${cssHeight}px`;
  dom.redactLayer.style.width = `${cssWidth}px`;
  dom.redactLayer.style.height = `${cssHeight}px`;
  dom.pageLoading.hidden = false;
  updateChrome();

  try {
    if (page.raster) {
      dom.pageCanvas.hidden = true;
      dom.pageRaster.hidden = false;
      dom.pageRaster.src = page.raster.dataUrl;
      dom.pageRaster.style.width = `${cssWidth}px`;
      dom.pageRaster.style.height = `${cssHeight}px`;
    } else {
      dom.pageRaster.hidden = true;
      dom.pageCanvas.hidden = false;
      const doc = await ensureDoc(page.sourceId);
      if (serial !== renderSerial) return;
      await renderPage(doc, page.pageIndex, page.rotation, zoom * dpr(), dom.pageCanvas, (task) => {
        activeRenderTask = task;
      });
      if (serial !== renderSerial) return;
      dom.pageCanvas.style.width = `${cssWidth}px`;
      dom.pageCanvas.style.height = `${cssHeight}px`;
    }
    if (serial !== renderSerial) return;
    renderAnnotations();
    renderRedactions();
    dom.zoomValue.textContent = `${Math.round(zoom * 100)}%`;
  } catch (error) {
    if (serial === renderSerial && !(error instanceof Error && error.name === "RenderingCancelledException")) {
      showError(error);
    }
  } finally {
    if (serial === renderSerial) dom.pageLoading.hidden = true;
  }
}

function setZoom(value: number): void {
  state.zoomMode = "custom";
  state.zoom = clamp(value, 0.18, 4);
  void renderCurrent();
}

function fitPage(): void {
  state.zoomMode = "fit";
  void renderCurrent();
}

function renderAnnotations(): void {
  dom.pageOverlays.innerHTML = "";
  const page = currentPage();
  if (!page) return;
  dom.pageOverlays.classList.toggle("interactive", state.tool !== "redact");
  const zoom = state.zoom;

  for (const annot of page.annotations) {
    const el = document.createElement("div");
    el.className = `annot${state.selectedAnnotId === annot.id ? " selected" : ""}${annot.type === "check" ? " annot-check" : ""}`;
    el.dataset.annotId = annot.id;
    el.style.left = `${annot.x * state.cssWidth}px`;
    el.style.top = `${annot.y * state.cssHeight}px`;

    if (annot.type === "text") {
      el.textContent = annot.text;
      el.style.fontSize = `${annot.size * zoom}px`;
      el.style.fontFamily = `"${annot.font || state.textFont}", "Segoe UI", Arial, sans-serif`;
      el.style.color = annot.color;
    } else {
      el.style.width = `${annot.size * zoom}px`;
      el.style.height = `${annot.size * zoom}px`;
      el.style.color = annot.color;
      el.innerHTML = `<svg viewBox="0 0 24 24"><path d="m4.5 12.5 4.6 4.6L19.5 6.8"/></svg>`;
    }

    const remove = document.createElement("button");
    remove.className = "annot-delete";
    remove.setAttribute("aria-label", t("textEditor.delete"));
    remove.innerHTML = `<svg><use href="#i-trash"/></svg><span>${t("textEditor.delete")}</span>`;
    remove.addEventListener("pointerdown", (event) => event.stopPropagation());
    remove.addEventListener("click", (event) => {
      event.stopPropagation();
      removeAnnotation(annot.id);
    });
    el.append(remove);

    el.addEventListener("pointerdown", (event) => startAnnotDrag(event, page, annot, el));
    el.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      event.stopPropagation();
      removeAnnotation(annot.id);
    });
    dom.pageOverlays.append(el);
  }
}

function renderRedactions(): void {
  const page = currentPage();
  dom.redactLayer.innerHTML = "";
  if (!page) return;
  for (const rect of page.redactions) {
    const box = document.createElement("div");
    box.className = "redact-box pending";
    box.style.left = `${rect.x * 100}%`;
    box.style.top = `${rect.y * 100}%`;
    box.style.width = `${rect.w * 100}%`;
    box.style.height = `${rect.h * 100}%`;
    dom.redactLayer.append(box);
  }
  updateOptions();
}

function startAnnotDrag(event: PointerEvent, page: PageModel, annot: Annotation, el: HTMLElement): void {
  if (state.tool === "redact") return;
  if ((event.target as Element).closest(".annot-delete")) return;
  event.stopPropagation();
  const now = Date.now();
  if (state.tool !== "select") {
    state.selectedAnnotId = annot.id;
    dom.pageOverlays.querySelectorAll<HTMLElement>(".annot").forEach((node) => {
      node.classList.toggle("selected", node.dataset.annotId === annot.id);
    });
    updateOptions();
    return;
  }
  if (
    annot.type === "text" &&
    lastAnnotPress.id === annot.id &&
    now - lastAnnotPress.time < 420
  ) {
    lastAnnotPress = { id: "", time: 0 };
    closeEditor(true);
    openTextEditor(page, annot);
    return;
  }
  lastAnnotPress = { id: annot.id, time: now };
  closeEditor(true);
  state.selectedAnnotId = annot.id;
  dom.pageOverlays.querySelectorAll<HTMLElement>(".annot").forEach((node) => {
    node.classList.toggle("selected", node.dataset.annotId === annot.id);
  });
  updateOptions();
  const before = snapshot();
  const rect = dom.pageShadow.getBoundingClientRect();
  const startX = event.clientX;
  const startY = event.clientY;
  const origin = { x: annot.x, y: annot.y };
  let moved = false;
  el.setPointerCapture(event.pointerId);

  const move = (moveEvent: PointerEvent) => {
    const dx = (moveEvent.clientX - startX) / rect.width;
    const dy = (moveEvent.clientY - startY) / rect.height;
    if (Math.abs(dx) > 0.001 || Math.abs(dy) > 0.001) moved = true;
    annot.x = clamp(origin.x + dx, 0, 0.985);
    annot.y = clamp(origin.y + dy, 0, 0.985);
    el.style.left = `${annot.x * state.cssWidth}px`;
    el.style.top = `${annot.y * state.cssHeight}px`;
  };

  const up = () => {
    el.removeEventListener("pointermove", move);
    el.removeEventListener("pointerup", up);
    el.removeEventListener("pointercancel", up);
    if (moved) {
      undoStack.push(before);
      if (undoStack.length > 30) undoStack.shift();
      redoStack = [];
      state.dirty = true;
      updateChrome();
    }
    renderAnnotations();
  };

  el.addEventListener("pointermove", move);
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", up);
}

function selectAnnotation(id: string | null): void {
  state.selectedAnnotId = id;
  renderAnnotations();
  updateOptions();
}

function removeAnnotation(id: string): void {
  const page = currentPage();
  if (!page) return;
  const index = page.annotations.findIndex((annot) => annot.id === id);
  if (index === -1) return;
  pushSnapshot();
  page.annotations.splice(index, 1);
  state.selectedAnnotId = null;
  state.dirty = true;
  renderAnnotations();
  updateOptions();
  showToast(t("toast.removedAnnot"), { action: t("toast.undo"), onAction: undo });
}

function closeEditor(commit: boolean): void {
  if (!editor) return;
  const handle = editor;
  editor = null;
  handle.el.remove();
  if (commit) handle.commit();
  else handle.cancel();
}

function openTextEditor(page: PageModel, existing: Annotation | null, point?: { x: number; y: number }): void {
  closeEditor(false);
  let x = existing?.x ?? point?.x ?? 0.1;
  let y = existing?.y ?? point?.y ?? 0.1;
  const el = document.createElement("div");
  el.className = "text-editor";
  el.innerHTML = `
    <textarea maxlength="600" placeholder="${t("textEditor.placeholder")}"></textarea>
    <div class="text-editor-row">
      <span class="text-editor-hint">${t("textEditor.hint")}</span>
      <div class="text-editor-actions">
        ${existing ? `<button class="btn ghost small" data-editor="delete">${t("textEditor.delete")}</button>` : ""}
        <button class="btn ghost small" data-editor="cancel">${t("action.cancel")}</button>
        <button class="btn primary small" data-editor="done">${t("textEditor.done")}</button>
      </div>
    </div>
  `;
  const textarea = el.querySelector("textarea")!;
  textarea.value = existing?.text ?? "";
  const editorFont = existing?.font || state.textFont;
  const editorSize = existing?.size || state.textSize;
  textarea.style.fontFamily = `"${editorFont}", "Segoe UI", Arial, sans-serif`;
  textarea.style.fontSize = `${Math.max(12, Math.min(22, editorSize))}px`;
  const left = clamp(x * state.cssWidth + 10, 8, Math.max(8, state.cssWidth - 270));
  const top = clamp(y * state.cssHeight + 10, 8, Math.max(8, state.cssHeight - 150));
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
  el.addEventListener("pointerdown", (event) => event.stopPropagation());
  el.addEventListener("click", (event) => event.stopPropagation());
  dom.pageShadow.append(el);

  const finish = (save: boolean) => {
    if (editor?.el !== el) return;
    const value = textarea.value.trimEnd();
    const handle = editor;
    editor = null;
    el.remove();
    if (!save) {
      handle?.cancel();
      return;
    }
    if (!value.trim()) {
      if (existing) {
        pushSnapshot();
        page.annotations = page.annotations.filter((annot) => annot.id !== existing.id);
        state.selectedAnnotId = null;
        state.dirty = true;
        renderAnnotations();
        updateOptions();
      }
      handle?.cancel();
      return;
    }
    pushSnapshot();
    if (existing) {
      existing.text = value;
      state.selectedAnnotId = existing.id;
    } else {
      const annot: Annotation = {
        id: uid(),
        type: "text",
        x: clamp(x, 0, 0.98),
        y: clamp(y, 0, 0.98),
        text: value,
        size: state.textSize,
        color: state.textColor,
        font: state.textFont,
      };
      page.annotations.push(annot);
      state.selectedAnnotId = annot.id;
    }
    state.dirty = true;
    renderAnnotations();
    updateOptions();
  };

  editor = {
    el,
    commit: () => finish(true),
    cancel: () => {},
    setPoint: (nextX: number, nextY: number) => {
      if (existing) return;
      x = nextX;
      y = nextY;
      const nextLeft = clamp(x * state.cssWidth + 10, 8, Math.max(8, state.cssWidth - 270));
      const nextTop = clamp(y * state.cssHeight + 10, 8, Math.max(8, state.cssHeight - 150));
      el.style.left = `${nextLeft}px`;
      el.style.top = `${nextTop}px`;
    },
  };

  el.querySelector<HTMLButtonElement>('[data-editor="done"]')?.addEventListener("click", () => finish(true));
  el.querySelector<HTMLButtonElement>('[data-editor="cancel"]')?.addEventListener("click", () => finish(false));
  el.querySelector<HTMLButtonElement>('[data-editor="delete"]')?.addEventListener("click", () => {
    if (!existing) return;
    editor = null;
    el.remove();
    removeAnnotation(existing.id);
  });
  textarea.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      finish(false);
    } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      finish(true);
    }
  });
  window.setTimeout(() => {
    textarea.focus();
    textarea.select();
  }, 10);
}

async function pageForLines(page: PageModel): Promise<HTMLCanvasElement | null> {
  const width = 900;
  if (page.id === state.currentId && dom.pageLoading.hidden) {
    if (!page.raster && !dom.pageCanvas.hidden && dom.pageCanvas.width > 0) {
      const canvas = document.createElement("canvas");
      canvas.width = dom.pageCanvas.width;
      canvas.height = dom.pageCanvas.height;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (context) {
        context.drawImage(dom.pageCanvas, 0, 0);
        return canvas;
      }
    }
    if (page.raster && !dom.pageRaster.hidden && dom.pageRaster.complete) {
      const targetWidth = Math.min(width, dom.pageRaster.naturalWidth || width);
      const scale = targetWidth / Math.max(1, dom.pageRaster.naturalWidth);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(dom.pageRaster.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(dom.pageRaster.naturalHeight * scale));
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (context) {
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(dom.pageRaster, 0, 0, canvas.width, canvas.height);
        return canvas;
      }
    }
  }
  if (page.raster) {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Could not load page"));
      img.src = page.raster!.dataUrl;
    });
    const scale = Math.min(1, width / image.width);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return null;
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  }
  const doc = await ensureDoc(page.sourceId);
  const pdfPage = await doc.getPage(page.pageIndex + 1);
  const base = pdfPage.getViewport({ scale: 1, rotation: page.rotation });
  const scale = Math.min(1.8, width / base.width);
  const viewport = pdfPage.getViewport({ scale, rotation: page.rotation });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  const context = canvas.getContext("2d", { willReadFrequently: true, alpha: false });
  if (!context) return null;
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  await pdfPage.render({ canvasContext: context, viewport, background: "#ffffff" }).promise;
  pdfPage.cleanup();
  return canvas;
}

async function detectFormLines(page: PageModel): Promise<FormLine[]> {
  if (page.sourceId === BLANK_SOURCE) return [];
  const cached = lineCache.get(page.id);
  if (cached) return cached;
  const task = (async () => {
    try {
      const canvas = await pageForLines(page);
      if (!canvas) return [];
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) return [];
      const { width, height } = canvas;
      const data = context.getImageData(0, 0, width, height).data;
      const rows: { start: number; end: number; x1: number; x2: number }[] = [];
      const minRun = Math.max(28, Math.floor(width * 0.16));
      for (let y = 0; y < height; y += 1) {
        let runStart = 0;
        let runLength = 0;
        let bestLength = 0;
        let bestStart = 0;
        for (let x = 0; x < width; x += 1) {
          const offset = (y * width + x) * 4;
          const r = data[offset];
          const g = data[offset + 1];
          const b = data[offset + 2];
          const a = data[offset + 3];
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          const neutral = Math.abs(r - g) < 26 && Math.abs(g - b) < 26;
          const dark = a > 40 && lum < 242 && neutral;
          if (dark) {
            if (runLength === 0) runStart = x;
            runLength += 1;
            if (runLength > bestLength) {
              bestLength = runLength;
              bestStart = runStart;
            }
          } else {
            runLength = 0;
          }
        }
        if (bestLength >= minRun) {
          rows.push({ start: y, end: y, x1: bestStart / width, x2: (bestStart + bestLength) / width });
        }
      }
      const groups: typeof rows = [];
      for (const row of rows) {
        const last = groups[groups.length - 1];
        if (last && row.start - last.end <= 2) {
          last.end = row.end;
          last.x1 = Math.min(last.x1, row.x1);
          last.x2 = Math.max(last.x2, row.x2);
        } else {
          groups.push({ ...row });
        }
      }
      return groups
        .filter((group) => group.end - group.start <= 7)
        .map((group) => ({
          y: (group.start + group.end + 1) / 2 / height,
          x1: group.x1,
          x2: group.x2,
        }))
        .filter((line) => line.y > 0.04 && line.y < 0.98);
    } catch {
      lineCache.delete(page.id);
      return [];
    }
  })();
  lineCache.set(page.id, task);
  return task;
}

function showSnapGuide(y: number): void {
  window.clearTimeout(snapGuideTimer);
  dom.snapGuide.style.top = `${y * state.cssHeight}px`;
  dom.snapGuide.hidden = false;
  snapGuideTimer = window.setTimeout(() => {
    dom.snapGuide.hidden = true;
  }, 900);
}

async function snapTextPoint(
  page: PageModel,
  x: number,
  y: number,
  fontSize: number,
): Promise<{ x: number; y: number; snapped: boolean }> {
  const lines = await detectFormLines(page);
  if (!lines.length) return { x, y, snapped: false };
  const size = pageSize(page);
  const tolerance = Math.max(6, fontSize * 1.4) / size.height;
  let nearest: FormLine | null = null;
  let distance = Number.POSITIVE_INFINITY;
  for (const line of lines) {
    const diff = Math.abs(line.y - y);
    if (diff < distance && diff <= tolerance && x >= line.x1 - 0.04 && x <= line.x2 + 0.06) {
      nearest = line;
      distance = diff;
    }
  }
  if (!nearest) return { x, y, snapped: false };
  const top = nearest.y - (fontSize * 0.8) / size.height;
  return { x: clamp(x, nearest.x1 + 0.003, 0.97), y: clamp(top, 0.01, 0.96), snapped: true };
}

async function handlePageClick(event: MouseEvent): Promise<void> {
  const clickSerial = ++textClickSerial;
  if ((event.target as Element).closest(".annot, .text-editor, .annot-delete")) return;
  if (editor) {
    closeEditor(true);
    return;
  }
  const page = currentPage();
  if (!page) return;
  if (state.tool === "select") {
    if (state.selectedAnnotId) selectAnnotation(null);
    return;
  }
  if (state.tool === "redact") return;
  const rect = dom.pageShadow.getBoundingClientRect();
  let x = clamp((event.clientX - rect.left) / rect.width, 0, 1);
  let y = clamp((event.clientY - rect.top) / rect.height, 0, 1);

  if (state.tool === "text") {
    openTextEditor(page, null, { x, y });
    if (state.snapToLines) {
      void snapTextPoint(page, x, y, state.textSize).then((snapped) => {
        if (clickSerial !== textClickSerial || !snapped.snapped) return;
        editor?.setPoint?.(snapped.x, snapped.y);
        showSnapGuide(snapped.y + (state.textSize * 0.8) / pageSize(page).height);
      });
    }
  } else if (state.tool === "check") {
    const size = pageSize(page);
    const annot: Annotation = {
      id: uid(),
      type: "check",
      x: clamp(x - state.checkSize / (2 * size.width), 0, 0.98),
      y: clamp(y - state.checkSize / (2 * size.height), 0, 0.98),
      text: "",
      size: state.checkSize,
      color: state.textColor,
      font: state.textFont,
    };
    pushSnapshot();
    page.annotations.push(annot);
    state.selectedAnnotId = annot.id;
    state.dirty = true;
    renderAnnotations();
    updateOptions();
  }
}

/* ------------------------------------------------------------------ */
/* redaction                                                           */
/* ------------------------------------------------------------------ */

function setupRedactionLayer(): void {
  let drawing = false;
  let start = { x: 0, y: 0 };
  let box: HTMLElement | null = null;
  let before: Snapshot | null = null;

  dom.redactLayer.addEventListener("pointerdown", (event) => {
    if (state.tool !== "redact" || event.button !== 0) return;
    const page = currentPage();
    if (!page) return;
    event.preventDefault();
    const rect = dom.pageShadow.getBoundingClientRect();
    start = {
      x: clamp((event.clientX - rect.left) / rect.width, 0, 1),
      y: clamp((event.clientY - rect.top) / rect.height, 0, 1),
    };
    drawing = true;
    before = snapshot();
    box = document.createElement("div");
    box.className = "redact-box";
    dom.redactLayer.append(box);
    dom.redactLayer.setPointerCapture(event.pointerId);
  });

  dom.redactLayer.addEventListener("pointermove", (event) => {
    if (!drawing || !box) return;
    const rect = dom.pageShadow.getBoundingClientRect();
    const x = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    const y = clamp((event.clientY - rect.top) / rect.height, 0, 1);
    const left = Math.min(start.x, x);
    const top = Math.min(start.y, y);
    const width = Math.abs(x - start.x);
    const height = Math.abs(y - start.y);
    box.style.left = `${left * 100}%`;
    box.style.top = `${top * 100}%`;
    box.style.width = `${width * 100}%`;
    box.style.height = `${height * 100}%`;
  });

  const finish = (event: PointerEvent) => {
    if (!drawing) return;
    drawing = false;
    const rect = dom.pageShadow.getBoundingClientRect();
    const x = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    const y = clamp((event.clientY - rect.top) / rect.height, 0, 1);
    const left = Math.min(start.x, x);
    const top = Math.min(start.y, y);
    const width = Math.abs(x - start.x);
    const height = Math.abs(y - start.y);
    box?.remove();
    box = null;
    if (width < 0.008 || height < 0.006 || !before) {
      before = null;
      return;
    }
    const page = currentPage();
    if (!page) return;
    undoStack.push(before);
    if (undoStack.length > 30) undoStack.shift();
    redoStack = [];
    before = null;
    page.redactions.push({ id: uid(), x: left, y: top, w: width, h: height });
    state.dirty = true;
    renderRedactions();
    updateChrome();
  };

  dom.redactLayer.addEventListener("pointerup", finish);
  dom.redactLayer.addEventListener("pointercancel", () => {
    drawing = false;
    box?.remove();
    box = null;
    before = null;
  });
}

function annotationBounds(annot: Annotation, page: PageModel): RedactRect {
  const size = pageSize(page);
  let widthPts: number;
  let heightPts: number;
  if (annot.type === "text") {
    const lines = annot.text.split("\n");
    const longest = Math.max(1, ...lines.map((line) => line.length));
    widthPts = Math.min(size.width, longest * annot.size * 0.58 + 4);
    heightPts = Math.min(size.height, lines.length * annot.size * 1.25);
  } else {
    widthPts = annot.size;
    heightPts = annot.size;
  }
  return {
    id: annot.id,
    x: annot.x,
    y: annot.y,
    w: widthPts / size.width,
    h: heightPts / size.height,
  };
}

function annotationTouchesRedaction(annot: Annotation, page: PageModel): boolean {
  const box = annotationBounds(annot, page);
  return page.redactions.some(
    (rect) =>
      box.x < rect.x + rect.w &&
      box.x + box.w > rect.x &&
      box.y < rect.y + rect.h &&
      box.y + box.h > rect.y,
  );
}

async function applyRedactions(): Promise<void> {
  const page = currentPage();
  if (!page || !page.redactions.length || state.busy) return;
  setBusy(true);
  dom.pageLoading.hidden = false;
  try {
    const size = pageSize(page);
    const doc = page.raster ? undefined : await ensureDoc(page.sourceId);
    const canvas = await renderPageBitmap(doc, page, size);
    const snapshotBefore = snapshot();
    const raster: RasterPage = {
      dataUrl: canvas.toDataURL("image/png"),
      widthPt: size.width,
      heightPt: size.height,
    };
    undoStack.push(snapshotBefore);
    if (undoStack.length > 30) undoStack.shift();
    redoStack = [];
    page.annotations = page.annotations.filter((annot) => !annotationTouchesRedaction(annot, page));
    page.raster = raster;
    page.rotation = 0;
    page.redactions = [];
    rasterThumbCache.delete(page.id);
    lineCache.delete(page.id);
    state.dirty = true;
    renderRail();
    updateChrome();
    await renderCurrent();
    showToast(t("toast.redacted"));
  } catch (error) {
    showError(error);
  } finally {
    setBusy(false);
    dom.pageLoading.hidden = true;
  }
}

function clearRedactions(): void {
  const page = currentPage();
  if (!page || !page.redactions.length) return;
  pushSnapshot();
  page.redactions = [];
  state.dirty = true;
  renderRedactions();
  updateChrome();
}

/* ------------------------------------------------------------------ */
/* tools and options                                                   */
/* ------------------------------------------------------------------ */

function setTool(tool: Tool): void {
  closeEditor(true);
  state.tool = tool;
  if (tool !== "select") state.selectedAnnotId = null;
  document.querySelectorAll<HTMLElement>(".tool-btn").forEach((button) => {
    button.classList.toggle("active", button.dataset.tool === tool);
  });
  dom.redactLayer.classList.toggle("active", tool === "redact");
  renderAnnotations();
  updateOptions();
  if (tool === "text") {
    const page = currentPage();
    if (page) void detectFormLines(page);
  }
}

function updateOptions(): void {
  const page = currentPage();
  let mode: Tool | "annot-text" | "annot-check" = state.tool;
  let selected: Annotation | undefined;
  if (state.tool === "select" && state.selectedAnnotId && page) {
    selected = page.annotations.find((annot) => annot.id === state.selectedAnnotId);
    if (selected) mode = selected.type === "text" ? "annot-text" : "annot-check";
  }
  const show = Boolean(page) && mode !== "select";
  dom.optionsBar.hidden = !show;
  dom.optText.hidden = mode !== "text" && mode !== "annot-text";
  dom.optCheck.hidden = mode !== "check" && mode !== "annot-check";
  dom.optRedact.hidden = mode !== "redact";
  dom.optSelect.hidden = true;
  dom.fontSizeInput.value = String(selected?.type === "text" ? selected.size : state.textSize);
  dom.checkSizeInput.value = String(selected?.type === "check" ? selected.size : state.checkSize);
  const font = selected?.type === "text" ? selected.font || state.textFont : state.textFont;
  if (dom.fontFamily.value !== font) dom.fontFamily.value = font;
  dom.applyRedact.disabled = !page?.redactions.length || state.busy;
  dom.clearRedact.disabled = !page?.redactions.length || state.busy;
  dom.textColors.querySelectorAll<HTMLElement>(".swatch").forEach((swatch) => {
    swatch.classList.toggle("active", swatch.dataset.color === (selected?.color || state.textColor));
  });
}

function changeTextSize(delta: number): void {
  setTextSizeValue(state.textSize + delta);
}

function setTextSizeValue(value: number): void {
  const next = clamp(Math.round(Number(value) || 14), 6, 96);
  const page = currentPage();
  const selected = page?.annotations.find((annot) => annot.id === state.selectedAnnotId);
  if (selected?.type === "text") {
    pushSnapshot();
    selected.size = next;
    state.dirty = true;
    renderAnnotations();
  } else {
    state.textSize = next;
  }
  const textarea = editor?.el.querySelector("textarea");
  if (textarea) textarea.style.fontSize = `${Math.max(12, Math.min(22, next))}px`;
  updateOptions();
}

function applyTextFont(font: string): void {
  const page = currentPage();
  const selected = page?.annotations.find((annot) => annot.id === state.selectedAnnotId);
  if (selected?.type === "text") {
    pushSnapshot();
    selected.font = font;
    state.dirty = true;
    renderAnnotations();
  }
  state.textFont = font;
  const textarea = editor?.el.querySelector("textarea");
  if (textarea) textarea.style.fontFamily = `"${font}", "Segoe UI", Arial, sans-serif`;
  updateOptions();
}

function changeCheckSize(delta: number): void {
  setCheckSizeValue(state.checkSize + delta);
}

function setCheckSizeValue(value: number): void {
  const next = clamp(Math.round(Number(value) || 18), 8, 96);
  const page = currentPage();
  const selected = page?.annotations.find((annot) => annot.id === state.selectedAnnotId);
  if (selected?.type === "check") {
    pushSnapshot();
    selected.size = next;
    state.dirty = true;
    renderAnnotations();
  } else {
    state.checkSize = next;
  }
  updateOptions();
}

function applyTextColor(color: string): void {
  const page = currentPage();
  const selected = page?.annotations.find((annot) => annot.id === state.selectedAnnotId);
  if (selected?.type === "text") {
    pushSnapshot();
    selected.color = color;
    state.dirty = true;
    renderAnnotations();
  }
  state.textColor = color;
  updateOptions();
}

/* ------------------------------------------------------------------ */
/* save spec                                                           */
/* ------------------------------------------------------------------ */

async function prepareSpec(pages: PageModel[]): Promise<api.SaveSpec> {
  const result: api.PageSpec[] = [];
  for (const page of pages) {
    const size = pageSize(page);
    const doc = page.raster ? undefined : await ensureDoc(page.sourceId);
    let rasterPng: string | undefined;
    let rasterWidth: number | undefined;
    let rasterHeight: number | undefined;
    if (page.raster && !page.redactions.length) {
      rasterPng = page.raster.dataUrl;
      rasterWidth = page.raster.widthPt;
      rasterHeight = page.raster.heightPt;
    } else if (page.raster || page.redactions.length) {
      const canvas = await renderPageBitmap(doc, page, size);
      rasterPng = canvas.toDataURL("image/png");
      rasterWidth = size.width;
      rasterHeight = size.height;
    }
    let overlayPng: string | undefined;
    const visibleAnnotations = page.redactions.length
      ? page.annotations.filter((annot) => !annotationTouchesRedaction(annot, page))
      : page.annotations;
    if (visibleAnnotations.length) {
      overlayPng = makeOverlayPng(visibleAnnotations, size);
    }
    result.push({
      sourceId: page.sourceId,
      pageIndex: page.pageIndex,
      rotation: rasterPng ? 0 : page.rotation,
      rasterPng,
      rasterWidth,
      rasterHeight,
      overlayPng,
    });
  }
  return { pages: result };
}

/* ------------------------------------------------------------------ */
/* modals                                                              */
/* ------------------------------------------------------------------ */

function esc(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function openModal(
  html: string,
  actions: { label: string; primary?: boolean; danger?: boolean; disabled?: boolean; onClick: () => void }[] = [],
  options: { closable?: boolean; onClose?: () => void } = {},
): void {
  modalEpoch += 1;
  modalOnClose = options.onClose ?? null;
  dom.modalContent.innerHTML = html;
  dom.modalActions.innerHTML = "";
  for (const action of actions) {
    const button = document.createElement("button");
    button.className = `btn ${action.primary ? "primary" : action.danger ? "danger" : "ghost"}`;
    button.textContent = action.label;
    button.disabled = Boolean(action.disabled);
    button.addEventListener("click", action.onClick);
    dom.modalActions.append(button);
  }
  dom.modalActions.hidden = actions.length === 0;
  dom.modalClose.hidden = options.closable === false;
  dom.modalBackdrop.hidden = false;
  dom.modal.scrollTop = 0;
  window.setTimeout(() => {
    dom.modal.querySelector<HTMLElement>("input, select, button.primary")?.focus();
  }, 20);
}

function closeModal(): void {
  if (dom.modalBackdrop.hidden) return;
  dom.modalBackdrop.hidden = true;
  dom.modalContent.innerHTML = "";
  dom.modalActions.innerHTML = "";
  modalEpoch += 1;
  const callback = modalOnClose;
  modalOnClose = null;
  callback?.();
}

function modalLoading(title: string, subtitle: string): void {
  openModal(
    `<h2>${title}</h2><p class="modal-sub">${subtitle}</p><div class="modal-loading"><span class="spinner"></span><span>${t("modal.preparing")}</span></div>`,
    [],
  );
}

function modalError(title: string, error: unknown): void {
  openModal(
    `<h2>${esc(title)}</h2><div class="modal-error"><svg><use href="#i-alert"/></svg><span>${esc(describeError(error))}</span></div>`,
    [{ label: t("action.cancel"), onClick: closeModal }],
  );
}

async function openCompress(): Promise<void> {
  if (!state.pages.length || state.busy) return;
  if (editor) closeEditor(true);
  modalLoading(t("modal.compress.title"), t("modal.compress.sub"));
  const epoch = modalEpoch;
  try {
    const spec = await prepareSpec(state.pages);
    const assembled = await api.assemblePreview(spec);
    if (epoch !== modalEpoch) return;
    showCompressForm(assembled);
  } catch (error) {
    if (epoch === modalEpoch) modalError(t("modal.compress.title"), error);
  }
}

function showCompressForm(assembled: api.PreviewInfo): void {
  const name = esc(primaryName());
  openModal(
    `<h2>${t("modal.compress.title")}</h2>
     <p class="modal-sub">${t("modal.compress.sub")}</p>
     <div class="compress-summary">
       <div class="compress-file">
         <span class="compress-file-icon"><svg><use href="#i-file"/></svg></span>
         <div><div class="compress-file-name">${name}</div><div class="compress-file-size">${t("compress.original")} · ${formatBytes(assembled.size)}</div></div>
       </div>
       <span class="compress-arrow"><svg><use href="#i-arrow-right"/></svg></span>
       <div class="compress-result loading" id="compress-result">
         <div class="compress-result-size" id="compress-size">${t("compress.calculating")}</div>
         <div class="compress-result-delta" id="compress-delta"></div>
       </div>
     </div>
     <div class="field">
       <div class="field-head"><span class="field-label">${t("compress.quality")}</span><span class="field-value" id="quality-value">72%</span></div>
       <input id="quality-range" type="range" min="35" max="92" step="1" value="72" style="--range-pct:64%">
     </div>
     <div class="field">
       <div class="field-head"><span class="field-label">${t("compress.maxDim")}</span></div>
       <select id="max-dim">
         <option value="0">${t("compress.keepOriginal")}</option>
         <option value="2200">${t("compress.px2200")}</option>
         <option value="1600" selected>${t("compress.px1600")}</option>
         <option value="1200">${t("compress.px1200")}</option>
       </select>
     </div>
     <div class="compress-note"><svg><use href="#i-shield"/></svg><span>${t("compress.note")}</span></div>
     <div id="compress-error"></div>`,
    [
      { label: t("action.cancel"), onClick: closeModal },
      {
        label: t("compress.apply"),
        primary: true,
        disabled: true,
        onClick: () => void applyCompression(assembled.token),
      },
    ],
  );

  const range = q<HTMLInputElement>("#quality-range", dom.modal);
  const qualityValue = q<HTMLElement>("#quality-value", dom.modal);
  const maxDimSelect = q<HTMLSelectElement>("#max-dim", dom.modal);
  const sizeEl = q<HTMLElement>("#compress-size", dom.modal);
  const deltaEl = q<HTMLElement>("#compress-delta", dom.modal);
  const resultEl = q<HTMLElement>("#compress-result", dom.modal);
  const errorEl = q<HTMLElement>("#compress-error", dom.modal);
  const applyButton = dom.modalActions.querySelector<HTMLButtonElement>(".btn.primary");
  const epoch = modalEpoch;
  let quality = 72;
  let maxDim = 1600;
  let previewToken: string | null = null;
  let timer = 0;
  let seq = 0;

  const updateRange = () => {
    const percent = ((quality - 35) / (92 - 35)) * 100;
    range.style.setProperty("--range-pct", `${percent}%`);
    qualityValue.textContent = t("compress.qualityValue", { value: quality });
  };

  const schedule = (delay: number) => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void runPreview(), delay);
  };

  const runPreview = async (): Promise<void> => {
    const current = ++seq;
    previewToken = null;
    resultEl.classList.add("loading");
    sizeEl.textContent = t("compress.calculating");
    deltaEl.textContent = "";
    errorEl.innerHTML = "";
    if (applyButton) applyButton.disabled = true;
    try {
      const preview = await api.compressPreview(assembled.token, quality, maxDim);
      if (epoch !== modalEpoch || current !== seq) return;
      previewToken = preview.token;
      resultEl.classList.remove("loading");
      sizeEl.textContent = formatBytes(preview.size);
      const diff = assembled.size > 0 ? Math.round((1 - preview.size / assembled.size) * 100) : 0;
      deltaEl.textContent =
        diff === 0
          ? t("compress.same")
          : diff > 0
            ? t("compress.reduce", { value: diff })
            : t("compress.bigger", { value: Math.abs(diff) });
      deltaEl.classList.toggle("bigger", diff < 0);
      if (applyButton) applyButton.disabled = false;
    } catch (error) {
      if (epoch !== modalEpoch || current !== seq) return;
      resultEl.classList.remove("loading");
      sizeEl.textContent = "—";
      errorEl.innerHTML = `<div class="modal-error"><svg><use href="#i-alert"/></svg><span>${esc(describeError(error))}</span></div>`;
    }
  };

  range.addEventListener("input", () => {
    quality = Number(range.value);
    updateRange();
    schedule(380);
  });
  maxDimSelect.addEventListener("change", () => {
    maxDim = Number(maxDimSelect.value);
    schedule(10);
  });

  async function applyCompression(token: string): Promise<void> {
    if (!previewToken) return;
    const dest = await api.pickSavePath(defaultOutputPath("-compressed"));
    if (!dest) return;
    const normalized = /\.pdf$/i.test(dest) ? dest : `${dest}.pdf`;
    if (applyButton) {
      applyButton.disabled = true;
      applyButton.textContent = t("modal.saving");
    }
    try {
      const result = await api.savePreview(previewToken, normalized);
      closeModal();
      showToast(`${t("compress.done")} · ${formatBytes(result.size)}`);
    } catch (error) {
      if (epoch === modalEpoch) errorEl.innerHTML = `<div class="modal-error"><svg><use href="#i-alert"/></svg><span>${esc(describeError(error))}</span></div>`;
      if (applyButton) {
        applyButton.disabled = false;
        applyButton.textContent = t("compress.apply");
      }
    }
  }

  updateRange();
  void runPreview();
}

function parseRange(input: string, max: number): number[] | null {
  const value = input.replaceAll("–", "-").trim();
  if (!value) return null;
  const pages = new Set<number>();
  for (const raw of value.split(",")) {
    const token = raw.trim();
    if (!token) continue;
    const match = token.match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!match) return null;
    const start = Number(match[1]);
    const end = match[2] ? Number(match[2]) : start;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 1 || end < 1) return null;
    const from = Math.min(start, end);
    const to = Math.min(Math.max(start, end), max);
    for (let index = from; index <= to; index += 1) pages.add(index);
  }
  return [...pages].sort((a, b) => a - b);
}

function openExtract(): void {
  if (!state.pages.length) return;
  if (editor) closeEditor(true);
  const max = state.pages.length;
  openModal(
    `<h2>${t("modal.extract.title")}</h2>
     <p class="modal-sub">${t("modal.extract.sub")}</p>
     <div class="field">
       <div class="field-head"><span class="field-label">${t("extract.rangeLabel")}</span><span class="field-value" id="range-count"></span></div>
       <input class="text-input" id="range-input" value="1-${max}" placeholder="${t("extract.rangePlaceholder")}">
       <p class="range-help">${t("extract.rangeHelp")}</p>
     </div>
     <div id="extract-error"></div>`,
    [
      { label: t("action.cancel"), onClick: closeModal },
      {
        label: t("extract.save"),
        primary: true,
        onClick: () => void performExtract(),
      },
    ],
  );
  const input = q<HTMLInputElement>("#range-input", dom.modal);
  const count = q<HTMLElement>("#range-count", dom.modal);
  const error = q<HTMLElement>("#extract-error", dom.modal);
  const primary = dom.modalActions.querySelector<HTMLButtonElement>(".btn.primary");
  const update = () => {
    const pages = parseRange(input.value, max);
    count.textContent = pages ? t("extract.count", { count: pages.length }) : "—";
    if (primary) primary.disabled = !pages || pages.length === 0;
    error.innerHTML = "";
  };
  input.addEventListener("input", update);
  update();
  window.setTimeout(() => input.select(), 20);

  async function performExtract(): Promise<void> {
    const indices = parseRange(input.value, max);
    if (!indices || !indices.length) {
      error.innerHTML = `<div class="modal-error"><svg><use href="#i-alert"/></svg><span>${t("extract.error")}</span></div>`;
      return;
    }
    const dest = await api.pickSavePath(defaultOutputPath("-pages"));
    if (!dest) return;
    const normalized = /\.pdf$/i.test(dest) ? dest : `${dest}.pdf`;
    if (primary) {
      primary.disabled = true;
      primary.textContent = t("modal.saving");
    }
    try {
      const subset = indices.map((number) => state.pages[number - 1]).filter(Boolean);
      const spec = await prepareSpec(subset);
      const result = await api.saveDocument(spec, normalized);
      closeModal();
      showToast(`${t("toast.exported", { name: result.path.split(/[\\/]/).pop() || "" })} · ${formatBytes(result.size)}`);
    } catch (err) {
      error.innerHTML = `<div class="modal-error"><svg><use href="#i-alert"/></svg><span>${esc(describeError(err))}</span></div>`;
      if (primary) {
        primary.disabled = false;
        primary.textContent = t("extract.save");
      }
    }
  }
}

function openSplit(): void {
  if (!state.pages.length) return;
  if (editor) closeEditor(true);
  openModal(
    `<h2>${t("modal.split.title")}</h2>
     <p class="modal-sub">${t("modal.split.sub")}</p>
     <div class="radio-card active">
       <div class="radio-card-title"><span class="radio-dot"></span>${t("modal.split.every")}</div>
       <div class="radio-card-sub">${t("modal.split.everyHint")} · ${t("extract.count", { count: state.pages.length })}</div>
     </div>
     <div class="split-progress" id="split-progress"></div>`,
    [
      { label: t("action.cancel"), onClick: closeModal },
      {
        label: t("split.save"),
        primary: true,
        onClick: () => void performSplit(),
      },
    ],
  );
  const progress = q<HTMLElement>("#split-progress", dom.modal);
  const primary = dom.modalActions.querySelector<HTMLButtonElement>(".btn.primary");
  const epoch = modalEpoch;
  const cancel = () => {
    /* modal close simply cancels the UI; writes already completed are kept */
  };

  async function performSplit(): Promise<void> {
    const folder = await api.pickFolder();
    if (!folder) return;
    if (primary) {
      primary.disabled = true;
      primary.textContent = t("modal.saving");
    }
    const sep = folder.includes("\\") ? "\\" : "/";
    const base = (state.pages[0] ? sourceName(state.pages[0]) : "document.pdf").replace(/\.pdf$/i, "");
    let created = 0;
    try {
      for (let index = 0; index < state.pages.length; index += 1) {
        if (epoch !== modalEpoch) return;
        progress.textContent = `${index + 1} / ${state.pages.length}`;
        const spec = await prepareSpec([state.pages[index]]);
        const filename = `${base}-${String(index + 1).padStart(2, "0")}.pdf`;
        await api.saveDocument(spec, `${folder}${sep}${filename}`);
        created += 1;
      }
      closeModal();
      showToast(t("split.done", { count: created }));
    } catch (error) {
      progress.textContent = describeError(error);
      if (primary) {
        primary.disabled = false;
        primary.textContent = t("split.save");
      }
    }
  }
  cancel();
}

function openShortcuts(): void {
  const rows: [string, string][] = [
    ["Ctrl + S", t("shortcut.save")],
    ["Ctrl + Shift + S", t("shortcut.saveAs")],
    ["Ctrl + Z", t("shortcut.undo")],
    ["Ctrl + Y", t("shortcut.redo")],
    ["Delete", t("shortcut.delete")],
    ["Esc", t("shortcut.escape")],
    ["Ctrl + O", t("shortcut.open")],
    ["+ / −", t("shortcut.zoom")],
    ["PgUp / PgDn", t("shortcut.pages")],
    ["V / T / C", t("shortcut.tools")],
    ["Shift + R", t("shortcut.rotate")],
  ];
  openModal(
    `<h2>${t("modal.shortcuts.title")}</h2><p class="modal-sub">${t("modal.shortcuts.sub")}</p>
     <div class="shortcut-grid">${rows.map(([key, label]) => `<span class="shortcut-label">${esc(label)}</span><span><kbd>${esc(key)}</kbd></span>`).join("")}</div>`,
    [{ label: t("action.closeModal"), onClick: closeModal }],
  );
}

function openAbout(): void {
  openModal(
    `<h2>${t("modal.about.title")}</h2>
     <div class="about-block">
       <span class="about-logo"><svg><use href="#i-logo"/></svg></span>
       <div><div class="about-name">Folio</div><div class="about-version">1.0.1 · ${t("about.tech")}</div></div>
     </div>
     <p class="about-text">${t("about.tagline")}<br><br>${t("about.text")}</p>
     <p class="compress-note"><svg><use href="#i-shield"/></svg><span>${t("about.local")}</span></p>`,
    [{ label: t("action.closeModal"), onClick: closeModal }],
  );
}

function forceQuitApp(): void {
  closingAllowed = true;
  void api.forceQuit().catch(() => {
    if (isTauri) void getCurrentWindow().close();
  });
}

function confirmClose(): void {
  openModal(
    `<h2>${t("close.title")}</h2><p class="modal-sub">${t("close.sub")}</p>`,
    [
      { label: t("close.cancel"), onClick: closeModal },
      {
        label: t("close.without"),
        danger: true,
        onClick: () => {
          closeModal();
          forceQuitApp();
        },
      },
      {
        label: t("close.save"),
        primary: true,
        onClick: () => {
          closeModal();
          closeAfterSave = true;
          void saveCurrent(false);
        },
      },
    ],
  );
}

/* ------------------------------------------------------------------ */
/* menus, window, events                                               */
/* ------------------------------------------------------------------ */

function toggleMenu(force?: boolean): void {
  const open = force ?? dom.moreMenu.hidden;
  dom.moreMenu.hidden = !open;
  if (open) dom.moreBtn.classList.add("active");
  else dom.moreBtn.classList.remove("active");
}

function closeMenu(): void {
  if (!dom.moreMenu.hidden) toggleMenu(false);
}

async function setupWindow(): Promise<void> {
  if (!isTauri) return;
  const appWindow = getCurrentWindow();
  const updateMaxIcon = async () => {
    const maximized = await appWindow.isMaximized();
    const use = dom.winMax.querySelector("use");
    use?.setAttribute("href", maximized ? "#i-restore" : "#i-maximize");
  };
  dom.winMin.addEventListener("click", () => void appWindow.minimize());
  dom.winMax.addEventListener("click", () => void appWindow.toggleMaximize());
  dom.winClose.addEventListener("click", () => {
    if (state.dirty) confirmClose();
    else void api.forceQuit();
  });
  document.querySelector(".titlebar")?.addEventListener("dblclick", (event) => {
    if ((event.target as Element).closest("button, .lang-switch")) return;
    void appWindow.toggleMaximize();
  });
  void updateMaxIcon();
  await appWindow.onResized(() => void updateMaxIcon());
  await appWindow.onCloseRequested((event) => {
    if (!closingAllowed && state.dirty) {
      event.preventDefault();
      confirmClose();
    }
  });
}

async function setupDrop(): Promise<void> {
  if (isTauri) {
    const webview = getCurrentWebview();
    await webview.onDragDropEvent((event) => {
      const payload = event.payload;
      if (payload.type === "over") {
        dom.dropOverlay.hidden = false;
      } else if (payload.type === "drop") {
        dom.dropOverlay.hidden = true;
        if (payload.paths.length) void loadPaths(payload.paths, state.pages.length > 0);
      } else {
        dom.dropOverlay.hidden = true;
      }
    });
  } else {
    window.addEventListener("dragover", (event) => {
      event.preventDefault();
      dom.dropOverlay.hidden = false;
    });
    window.addEventListener("dragleave", (event) => {
      if (event.relatedTarget === null) dom.dropOverlay.hidden = true;
    });
    window.addEventListener("drop", (event) => {
      event.preventDefault();
      dom.dropOverlay.hidden = true;
      void loadPaths(["sample.pdf"], state.pages.length > 0);
    });
  }
}

function setupResize(): void {
  const observer = new ResizeObserver(() => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      if (!state.pages.length) return;
      if (state.zoomMode === "fit") void renderCurrent();
    }, 120);
  });
  observer.observe(dom.stageScroll);
}

function setupRailEvents(): void {
  dom.pageList.addEventListener("click", (event) => {
    if (suppressClick) return;
    const target = event.target as Element;
    const thumb = target.closest<HTMLElement>(".thumb");
    if (!thumb) return;
    const id = thumb.dataset.pageId;
    if (!id) return;
    const action = target.closest<HTMLElement>("[data-action]")?.dataset.action;
    if (action === "rotate") {
      event.stopPropagation();
      void rotatePageById(id);
      return;
    }
    if (action === "delete") {
      event.stopPropagation();
      deletePage(id);
      return;
    }
    selectPage(id);
  });
  dom.pageList.addEventListener("keydown", (event) => {
    const thumb = (event.target as Element).closest<HTMLElement>(".thumb");
    if (!thumb) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (thumb.dataset.pageId) selectPage(thumb.dataset.pageId);
    }
  });
  dom.pageList.addEventListener("dragstart", (event) => {
    const thumb = (event.target as Element).closest<HTMLElement>(".thumb");
    if (!thumb?.dataset.pageId) return;
    dragPageId = thumb.dataset.pageId;
    suppressClick = true;
    thumb.classList.add("dragging");
    event.dataTransfer?.setData("text/plain", dragPageId);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
  });
  dom.pageList.addEventListener("dragover", (event) => {
    if (!dragPageId) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    const thumb = (event.target as Element).closest<HTMLElement>(".thumb");
    dom.pageList.querySelectorAll(".thumb").forEach((item) => item.classList.remove("drop-before", "drop-after"));
    if (!thumb) return;
    const rect = thumb.getBoundingClientRect();
    dropBefore = event.clientY < rect.top + rect.height / 2;
    thumb.classList.add(dropBefore ? "drop-before" : "drop-after");
  });
  dom.pageList.addEventListener("drop", (event) => {
    event.preventDefault();
    const thumb = (event.target as Element).closest<HTMLElement>(".thumb");
    const targetId = thumb?.dataset.pageId;
    if (dragPageId && targetId) movePage(dragPageId, targetId, dropBefore);
    cleanupDrag();
  });
  dom.pageList.addEventListener("dragend", cleanupDrag);
  dom.pageList.addEventListener("dragleave", (event) => {
    if (!dom.pageList.contains(event.relatedTarget as Node)) {
      dom.pageList.querySelectorAll(".thumb").forEach((item) => item.classList.remove("drop-before", "drop-after"));
    }
  });
}

function cleanupDrag(): void {
  dragPageId = null;
  dom.pageList.querySelectorAll(".thumb").forEach((item) => item.classList.remove("dragging", "drop-before", "drop-after"));
  window.setTimeout(() => {
    suppressClick = false;
  }, 50);
}

function setupEvents(): void {
  dom.emptyOpen.addEventListener("click", () => void pickAndOpen(false));
  dom.emptyNew.addEventListener("click", requestNewDocument);
  dom.openBtn.addEventListener("click", () => void pickAndOpen(state.pages.length > 0));
  dom.addFileBtn.addEventListener("click", () => void pickAndOpen(true));
  dom.railAddBtn.addEventListener("click", () => void pickAndOpen(true));
  dom.railPageBtn.addEventListener("click", addBlankPage);
  dom.saveBtn.addEventListener("click", () => void saveCurrent(false));
  dom.undoBtn.addEventListener("click", undo);
  dom.redoBtn.addEventListener("click", redo);
  dom.compressBtn.addEventListener("click", () => void openCompress());
  dom.themeBtn.addEventListener("click", () => applyTheme(state.theme === "dark" ? "light" : "dark"));
  document.querySelectorAll<HTMLElement>(".lang-opt").forEach((button) => {
    button.addEventListener("click", () => {
      const lang = button.dataset.lang as Lang;
      if (lang === state.lang) return;
      localStorage.setItem("folio-lang", lang);
      updateI18n(lang);
    });
  });

  dom.zoomOut.addEventListener("click", () => setZoom(state.zoom / 1.15));
  dom.zoomIn.addEventListener("click", () => setZoom(state.zoom * 1.15));
  dom.zoomValue.addEventListener("click", fitPage);
  dom.fitBtn.addEventListener("click", fitPage);
  dom.prevPage.addEventListener("click", () => stepPage(-1));
  dom.nextPage.addEventListener("click", () => stepPage(1));

  dom.pageShadow.addEventListener("click", handlePageClick);
  dom.pageShadow.addEventListener("dblclick", (event) => {
    const page = currentPage();
    if (!page || state.tool !== "select") return;
    const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>(".annot");
    const id = hit?.dataset.annotId;
    if (!id) return;
    const annot = page.annotations.find((item) => item.id === id);
    if (annot?.type === "text") {
      event.stopPropagation();
      openTextEditor(page, annot);
    }
  });
  setupRedactionLayer();

  document.querySelectorAll<HTMLElement>(".tool-btn").forEach((button) => {
    button.addEventListener("click", () => setTool(button.dataset.tool as Tool));
  });
  dom.fontDown.addEventListener("click", () => changeTextSize(-1));
  dom.fontUp.addEventListener("click", () => changeTextSize(1));
  dom.fontSizeInput.addEventListener("change", () => setTextSizeValue(Number(dom.fontSizeInput.value)));
  dom.checkDown.addEventListener("click", () => changeCheckSize(-1));
  dom.checkUp.addEventListener("click", () => changeCheckSize(1));
  dom.checkSizeInput.addEventListener("change", () => setCheckSizeValue(Number(dom.checkSizeInput.value)));
  dom.fontFamily.addEventListener("change", () => applyTextFont(dom.fontFamily.value));
  dom.snapLines.checked = state.snapToLines;
  dom.snapLines.addEventListener("change", () => {
    state.snapToLines = dom.snapLines.checked;
    if (!state.snapToLines) dom.snapGuide.hidden = true;
  });
  dom.textColors.querySelectorAll<HTMLElement>(".swatch").forEach((swatch) => {
    swatch.addEventListener("click", () => applyTextColor(swatch.dataset.color || "#17191F"));
  });
  dom.applyRedact.addEventListener("click", () => void applyRedactions());
  dom.clearRedact.addEventListener("click", clearRedactions);

  dom.moreBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    toggleMenu();
  });
  dom.moreMenu.addEventListener("click", (event) => event.stopPropagation());
  document.addEventListener("click", () => closeMenu());
  dom.menuNew.addEventListener("click", () => {
    closeMenu();
    requestNewDocument();
  });
  dom.menuAddPage.addEventListener("click", () => {
    closeMenu();
    addBlankPage();
  });
  dom.menuSaveAs.addEventListener("click", () => {
    closeMenu();
    void saveCurrent(true);
  });
  dom.menuExtract.addEventListener("click", () => {
    closeMenu();
    openExtract();
  });
  dom.menuSplit.addEventListener("click", () => {
    closeMenu();
    openSplit();
  });
  dom.menuShortcuts.addEventListener("click", () => {
    closeMenu();
    openShortcuts();
  });
  dom.menuAbout.addEventListener("click", () => {
    closeMenu();
    openAbout();
  });

  dom.modalClose.addEventListener("click", closeModal);
  dom.modalBackdrop.addEventListener("click", (event) => {
    if (event.target === dom.modalBackdrop && !dom.modalClose.hidden) closeModal();
  });

  document.addEventListener("keydown", handleKeydown);
}

function handleKeydown(event: KeyboardEvent): void {
  const target = event.target as HTMLElement;
  const typing = target.matches("input, textarea, select, [contenteditable='true']");

  if (event.key === "Escape") {
    if (!dom.modalBackdrop.hidden && !dom.modalClose.hidden) {
      closeModal();
      return;
    }
    closeMenu();
    if (editor) {
      closeEditor(false);
      return;
    }
    if (state.selectedAnnotId) {
      selectAnnotation(null);
      return;
    }
    setTool("select");
    return;
  }

  const command = event.ctrlKey || event.metaKey;
  if (command && event.key.toLowerCase() === "s") {
    event.preventDefault();
    if (event.shiftKey) void saveCurrent(true);
    else void saveCurrent(false);
    return;
  }
  if (command && event.key.toLowerCase() === "o") {
    event.preventDefault();
    void pickAndOpen(state.pages.length > 0);
    return;
  }
  if (command && event.key.toLowerCase() === "n") {
    event.preventDefault();
    requestNewDocument();
    return;
  }
  if (!dom.modalBackdrop.hidden || typing) return;

  if (command && event.key.toLowerCase() === "z") {
    event.preventDefault();
    if (event.shiftKey) redo();
    else undo();
    return;
  }
  if (command && event.key.toLowerCase() === "y") {
    event.preventDefault();
    redo();
    return;
  }
  if (event.key === "Delete") {
    event.preventDefault();
    if (state.selectedAnnotId) removeAnnotation(state.selectedAnnotId);
    else if (state.currentId) deletePage(state.currentId);
    return;
  }
  if (event.key === "+" || event.key === "=") {
    event.preventDefault();
    setZoom(state.zoom * 1.15);
    return;
  }
  if (event.key === "-") {
    event.preventDefault();
    setZoom(state.zoom / 1.15);
    return;
  }
  if (event.key === "0") {
    event.preventDefault();
    fitPage();
    return;
  }
  if (event.key === "PageDown" || event.key === "ArrowRight") {
    event.preventDefault();
    stepPage(1);
    return;
  }
  if (event.key === "PageUp" || event.key === "ArrowLeft") {
    event.preventDefault();
    stepPage(-1);
    return;
  }
  if (event.shiftKey && event.key.toLowerCase() === "r" && state.currentId) {
    event.preventDefault();
    void rotatePageById(state.currentId);
    return;
  }
  if (event.key.toLowerCase() === "v") setTool("select");
  else if (event.key.toLowerCase() === "t") setTool("text");
  else if (event.key.toLowerCase() === "c") setTool("check");
  else if (event.key.toLowerCase() === "r") setTool("redact");
}

/* ------------------------------------------------------------------ */
/* boot                                                                */
/* ------------------------------------------------------------------ */

async function boot(): Promise<void> {
  setupEvents();
  setupRailEvents();
  setupResize();
  void setupWindow();
  void setupDrop();
  updateChrome();
  try {
    if (!isTauri && new URLSearchParams(location.search).has("demo")) {
      await loadPaths(["sample.pdf"], false, { silent: true });
      return;
    }
    const path = await api.startupFile();
    if (path) await loadPaths([path], false, { silent: true });
  } catch (error) {
    showError(error);
  }
}

function init(): void {
  initTheme();
  initLanguage();
  updateChrome();
  void boot();
}

init();


