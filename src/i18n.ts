export type Lang = "ru" | "en";

type Dict = Record<string, string>;

const ru: Dict = {
  "app.name": "Folio",
  "action.open": "Открыть",
  "action.save": "Сохранить",
  "action.saveAs": "Сохранить как…",
  "action.undo": "Отменить",
  "action.redo": "Повторить",
  "action.compress": "Сжать",
  "action.theme": "Сменить тему",
  "action.minimize": "Свернуть",
  "action.maximize": "Развернуть",
  "action.close": "Закрыть",
  "action.fit": "По ширине",
  "action.more": "Ещё",
  "action.cancel": "Отмена",
  "action.closeModal": "Закрыть",
  "action.apply": "Применить",

  "empty.title": "PDF без лишнего",
  "empty.sub": "Собирайте, чистите и заполняйте документы. Всё остаётся на вашем компьютере.",
  "empty.open": "Открыть PDF",
  "empty.new": "Создать пустой PDF",
  "empty.drop": "или перетащите файлы в это окно",
  "empty.offline": "Работает офлайн",
  "empty.multi": "Несколько файлов сразу",
  "empty.free": "Без рекламы и подписок",
  "empty.local": "Локальная обработка",

  "tool.select": "Выбор",
  "tool.text": "Текст",
  "tool.check": "Галочка",
  "tool.redact": "Замазать",

  "text.font": "Шрифт",
  "text.size": "Размер",
  "text.snap": "По линиям",
  "text.color": "Цвет",
  "text.help": "Нажмите на страницу и введите текст",
  "check.size": "Размер",
  "check.help": "Нажмите, чтобы поставить галочку. Esc — выйти.",
  "redact.warning": "Текст будет удалён безвозвратно",
  "redact.help": "Обведите область. Затем сотрите страницу.",
  "redact.apply": "Стереть",
  "redact.clear": "Убрать области",
  "select.help": "Выберите страницу слева или нажмите на объект, чтобы изменить его.",

  "rail.pages": "Страницы",
  "rail.add": "Добавить файл",
  "rail.addFile": "Добавить файл",
  "rail.addPage": "Пустая страница",
  "rail.tip": "Перетащите страницы, чтобы изменить порядок",

  "menu.new": "Новый PDF",
  "menu.addPage": "Добавить страницу",
  "menu.saveAs": "Сохранить как…",
  "menu.extract": "Извлечь страницы…",
  "menu.split": "Разделить на файлы…",
  "menu.shortcuts": "Горячие клавиши",
  "menu.about": "О программе",

  "drop.title": "Отпустите, чтобы открыть",
  "drop.sub": "PDF · можно несколько файлов",

  "modal.compress.title": "Сжать для отправки",
  "modal.compress.sub": "Уменьшим изображения и упакуем файл. Текст и страницы останутся на месте.",
  "compress.original": "Сейчас",
  "compress.estimated": "После сжатия",
  "compress.quality": "Качество изображений",
  "compress.qualityValue": "{value}%",
  "compress.maxDim": "Разрешение картинок",
  "compress.originalSize": "Оригинальное",
  "compress.downscale": "Уменьшить большие изображения",
  "compress.calculating": "Считаем…",
  "compress.reduce": "−{value}%",
  "compress.bigger": "+{value}%",
  "compress.same": "Без изменений",
  "compress.note": "Размер рассчитывается по реальному результату, а не приблизительно.",
  "compress.apply": "Сжать и сохранить",
  "compress.error": "Не удалось рассчитать сжатие",
  "compress.done": "Сжатый файл сохранён",

  "modal.extract.title": "Извлечь страницы",
  "modal.extract.sub": "Выберите страницы и сохраните их отдельным PDF. Правки и пометки сохранятся.",
  "modal.split.title": "Разделить на файлы",
  "modal.split.sub": "Каждая страница станет отдельным PDF-файлом в выбранной папке.",
  "extract.rangeLabel": "Страницы",
  "extract.rangePlaceholder": "Например: 1-3, 5, 8-9",
  "extract.rangeHelp": "Можно перечислять номера и диапазоны через запятую.",
  "extract.count": "Страниц: {count}",
  "extract.save": "Извлечь и сохранить",
  "extract.error": "Проверьте номера страниц",
  "split.choose": "Выбрать папку",
  "split.save": "Разделить",
  "split.done": "Создано файлов: {count}",
  "modal.split.every": "Все страницы",
  "modal.split.everyHint": "По одному файлу на страницу",

  "modal.shortcuts.title": "Горячие клавиши",
  "modal.shortcuts.sub": "Всё нужное — под рукой.",
  "shortcut.save": "Сохранить",
  "shortcut.saveAs": "Сохранить как",
  "shortcut.undo": "Отменить",
  "shortcut.redo": "Повторить",
  "shortcut.delete": "Удалить страницу или пометку",
  "shortcut.escape": "Выйти из инструмента / закрыть окно",
  "shortcut.open": "Открыть файл",
  "shortcut.zoom": "Масштаб",
  "shortcut.pages": "Предыдущая / следующая страница",
  "shortcut.tools": "Инструменты: выбор, текст, галочка",
  "shortcut.rotate": "Повернуть страницу",

  "modal.about.title": "О программе",
  "about.tagline": "Спокойный редактор PDF для повседневных дел.",
  "about.text": "Folio работает полностью на вашем компьютере: файлы не отправляются в интернет. Соберите документ из нескольких PDF, уберите лишнее, сотрите конфиденциальные фрагменты, поставьте подпись или галочку и отправьте файл дальше.",
  "about.local": "Файлы не покидают устройство",
  "about.tech": "Rust · Tauri · PDF.js",
  "doc.combined": "Объединённый документ · файлов: {count}",
  "toast.noChanges": "Изменений нет",
  "close.title": "Закрыть Folio?",
  "close.sub": "Есть несохранённые изменения. Если закрыть сейчас, они пропадут.",
  "close.without": "Закрыть без сохранения",
  "close.save": "Сохранить и закрыть",
  "close.cancel": "Остаться",
  "newdoc.title": "Начать новый документ?",
  "newdoc.sub": "Несохранённые изменения текущего документа будут потеряны.",
  "newdoc.confirm": "Новый документ",
  "compress.keepOriginal": "Не уменьшать",
  "compress.px2200": "Высокое · 2200 px",
  "compress.px1600": "Обычное · 1600 px",
  "compress.px1200": "Маленькое · 1200 px",
  "modal.preparing": "Готовим документ…",
  "modal.saving": "Сохраняем…",

  "toast.opened": "Открыто: {name}",
  "toast.saved": "Сохранено · {size}",
  "toast.savedAs": "Сохранено: {name}",
  "toast.deleted": "Страница удалена",
  "toast.rotated": "Страница повёрнута",
  "toast.pageAdded": "Страница добавлена",
  "toast.newDoc": "Создан пустой документ",
  "toast.undo": "Отменить",
  "toast.redacted": "Текст стёрт безвозвратно",
  "toast.redactedApply": "Область замазана — текст удалён",
  "toast.added": "Добавлено страниц: {count}",
  "toast.removedAnnot": "Пометка удалена",
  "toast.copy": "Скопировано",
  "toast.error": "Не получилось: {error}",
  "toast.saveError": "Не удалось сохранить файл",
  "toast.openError": "Не удалось открыть PDF",
  "toast.encrypted": "PDF защищён паролем — пока не поддерживается",
  "toast.noPages": "После удаления не осталось страниц",
  "toast.exported": "Сохранено: {name}",

  "page.of": "{current} из {total}",
  "page.label": "Страница {number}",
  "page.rotatedBadge": "Поворот",
  "page.redactedBadge": "Стёрто",
  "file.pdf": "PDF-документ",
  "file.pages": "{count} СЃС‚СЂ.",
  "status.ready": "Готово",
  "doc.new": "Новый документ",
  "status.local": "Локально",
  "status.pages": "{count} страниц",
  "status.modified": "Есть несохранённые изменения",
  "status.unsaved": "Новый документ",
  "loading": "Открываем…",
  "saving": "Сохраняем…",
  "size.bytes": "Б",
  "size.kb": "КБ",
  "size.mb": "МБ",
  "size.gb": "ГБ",
  "textEditor.done": "Готово",
  "textEditor.placeholder": "Введите текст…",
  "textEditor.hint": "Enter — новая строка",
  "textEditor.delete": "Удалить",
  "error.generic": "что-то пошло не так",
  "error.password": "Файл защищён паролем",
  "error.invalidPdf": "Это не похоже на PDF",
  "error.saveNoPath": "Не выбран путь для сохранения",
  "menu.open": "Открыть…",
  "dialog.pdfFilter": "PDF-документы",
  "dialog.saveTitle": "Сохранить PDF",
  "dialog.openTitle": "Открыть PDF",
  "dialog.folderTitle": "Выберите папку",
  "unsaved.leave": "Закрыть без сохранения?",
  "annotation.text": "Текст",
  "annotation.check": "Галочка",
  "tooltip.drag": "Перетащите, чтобы изменить порядок",
  "tooltip.deletePage": "Удалить страницу",
  "tooltip.rotatePage": "Повернуть",
  "confidential": "Конфиденциально",
  "redact.appliedHint": "Страница превращена в изображение. Текст в файле удалён.",
  "redact.autoHint": "Замазанные области будут стёрты при сохранении.",
  "zoom.fit": "Вписать",
  "zoom.width": "По ширине",
  "count.pages": "{count}",
  "shortcut.check": "V",
  "shortcut.text": "T",
  "shortcut.select": "V",
  "shortcut.redact": "R"
};

const en: Dict = {
  "app.name": "Folio",
  "action.open": "Open",
  "action.save": "Save",
  "action.saveAs": "Save as…",
  "action.undo": "Undo",
  "action.redo": "Redo",
  "action.compress": "Compress",
  "action.theme": "Toggle theme",
  "action.minimize": "Minimize",
  "action.maximize": "Maximize",
  "action.close": "Close",
  "action.fit": "Fit width",
  "action.more": "More",
  "action.cancel": "Cancel",
  "action.closeModal": "Close",
  "action.apply": "Apply",

  "empty.title": "PDF, minus the noise",
  "empty.sub": "Combine, clean up, and fill in documents. Everything stays on your computer.",
  "empty.open": "Open a PDF",
  "empty.new": "Create a blank PDF",
  "empty.drop": "or drop files anywhere in this window",
  "empty.offline": "Works offline",
  "empty.multi": "Multiple files at once",
  "empty.free": "No ads or subscriptions",
  "empty.local": "Processed locally",

  "tool.select": "Select",
  "tool.text": "Text",
  "tool.check": "Check",
  "tool.redact": "Redact",

  "text.font": "Font",
  "text.size": "Size",
  "text.snap": "Snap to lines",
  "text.color": "Color",
  "text.help": "Click anywhere on the page and type",
  "check.size": "Size",
  "check.help": "Click to place a checkmark. Esc to exit.",
  "redact.warning": "Text will be permanently removed",
  "redact.help": "Draw over an area, then flatten the page.",
  "redact.apply": "Erase",
  "redact.clear": "Clear areas",
  "select.help": "Pick a page on the left, or click an item to edit it.",

  "rail.pages": "Pages",
  "rail.add": "Add file",
  "rail.addFile": "Add file",
  "rail.addPage": "Blank page",
  "rail.tip": "Drag pages to reorder them",

  "menu.new": "New PDF",
  "menu.addPage": "Add page",
  "menu.saveAs": "Save as…",
  "menu.extract": "Extract pages…",
  "menu.split": "Split into files…",
  "menu.shortcuts": "Keyboard shortcuts",
  "menu.about": "About",

  "drop.title": "Drop to open",
  "drop.sub": "PDF · multiple files welcome",

  "modal.compress.title": "Compress for sending",
  "modal.compress.sub": "Shrink images and pack the file. Text and pages stay intact.",
  "compress.original": "Now",
  "compress.estimated": "After compression",
  "compress.quality": "Image quality",
  "compress.qualityValue": "{value}%",
  "compress.maxDim": "Image resolution",
  "compress.originalSize": "Original",
  "compress.downscale": "Downscale large images",
  "compress.calculating": "Calculating…",
  "compress.reduce": "−{value}%",
  "compress.bigger": "+{value}%",
  "compress.same": "No change",
  "compress.note": "The size is measured from the actual output, not estimated.",
  "compress.apply": "Compress and save",
  "compress.error": "Could not calculate compression",
  "compress.done": "Compressed file saved",

  "modal.extract.title": "Extract pages",
  "modal.extract.sub": "Pick pages and save them as a separate PDF. Edits and notes are kept.",
  "modal.split.title": "Split into files",
  "modal.split.sub": "Each page becomes a separate PDF in the folder you choose.",
  "extract.rangeLabel": "Pages",
  "extract.rangePlaceholder": "e.g. 1-3, 5, 8-9",
  "extract.rangeHelp": "List page numbers and ranges, separated by commas.",
  "extract.count": "Pages: {count}",
  "extract.save": "Extract and save",
  "extract.error": "Check the page numbers",
  "split.choose": "Choose folder",
  "split.save": "Split",
  "split.done": "Created {count} files",
  "modal.split.every": "Every page",
  "modal.split.everyHint": "One file per page",

  "modal.shortcuts.title": "Keyboard shortcuts",
  "modal.shortcuts.sub": "Everything you need, within reach.",
  "shortcut.save": "Save",
  "shortcut.saveAs": "Save as",
  "shortcut.undo": "Undo",
  "shortcut.redo": "Redo",
  "shortcut.delete": "Delete page or annotation",
  "shortcut.escape": "Leave tool / close dialog",
  "shortcut.open": "Open file",
  "shortcut.zoom": "Zoom",
  "shortcut.pages": "Previous / next page",
  "shortcut.tools": "Tools: select, text, checkmark",
  "shortcut.rotate": "Rotate page",

  "modal.about.title": "About",
  "about.tagline": "A calm PDF editor for everyday things.",
  "about.text": "Folio runs entirely on your computer — files never go to the internet. Combine several PDFs, remove what you don't need, permanently erase confidential details, add a date or a checkmark, and send the file on.",
  "about.local": "Files never leave your device",
  "about.tech": "Rust · Tauri · PDF.js",

  "toast.opened": "Opened: {name}",
  "toast.saved": "Saved · {size}",
  "toast.savedAs": "Saved: {name}",
  "toast.deleted": "Page deleted",
  "toast.rotated": "Page rotated",
  "toast.pageAdded": "Page added",
  "toast.newDoc": "Blank document created",
  "toast.undo": "Undo",
  "toast.redacted": "Text permanently erased",
  "toast.redactedApply": "Area covered — text removed",
  "toast.added": "Pages added: {count}",
  "toast.removedAnnot": "Annotation removed",
  "toast.copy": "Copied",
  "toast.error": "Something went wrong: {error}",
  "toast.saveError": "Could not save the file",
  "toast.openError": "Could not open the PDF",
  "toast.encrypted": "Password-protected PDFs are not supported yet",
  "toast.noPages": "No pages left",
  "toast.exported": "Saved: {name}",

  "page.of": "{current} of {total}",
  "page.label": "Page {number}",
  "page.rotatedBadge": "Rotated",
  "page.redactedBadge": "Redacted",
  "file.pdf": "PDF document",
  "file.pages": "{count} pages",
  "status.ready": "Ready",
  "doc.new": "New document",
  "doc.combined": "Combined document · {count} files",
  "toast.noChanges": "No changes to save",
  "close.title": "Close Folio?",
  "close.sub": "There are unsaved changes. If you close now, they will be lost.",
  "close.without": "Close without saving",
  "close.save": "Save and close",
  "close.cancel": "Stay",
  "newdoc.title": "Start a new document?",
  "newdoc.sub": "Unsaved changes in the current document will be lost.",
  "newdoc.confirm": "New document",
  "compress.keepOriginal": "Do not downscale",
  "compress.px2200": "High · 2200 px",
  "compress.px1600": "Normal · 1600 px",
  "compress.px1200": "Small · 1200 px",
  "modal.preparing": "Preparing document…",
  "modal.saving": "Saving…",
  "status.local": "Local",
  "status.pages": "{count} pages",
  "status.modified": "Unsaved changes",
  "status.unsaved": "New document",
  "loading": "Opening…",
  "saving": "Saving…",
  "size.bytes": "B",
  "size.kb": "KB",
  "size.mb": "MB",
  "size.gb": "GB",
  "textEditor.done": "Done",
  "textEditor.placeholder": "Type something…",
  "textEditor.hint": "Enter for a new line",
  "textEditor.delete": "Delete",
  "error.generic": "something went wrong",
  "error.password": "File is password-protected",
  "error.invalidPdf": "That doesn't look like a PDF",
  "error.saveNoPath": "No save path selected",
  "menu.open": "Open…",
  "dialog.pdfFilter": "PDF documents",
  "dialog.saveTitle": "Save PDF",
  "dialog.openTitle": "Open PDF",
  "dialog.folderTitle": "Choose folder",
  "unsaved.leave": "Close without saving?",
  "annotation.text": "Text",
  "annotation.check": "Checkmark",
  "tooltip.drag": "Drag to reorder",
  "tooltip.deletePage": "Delete page",
  "tooltip.rotatePage": "Rotate",
  "confidential": "Confidential",
  "redact.appliedHint": "This page is now an image. Its text is gone from the file.",
  "redact.autoHint": "Redacted areas are erased when you save.",
  "zoom.fit": "Fit",
  "zoom.width": "Fit width",
  "count.pages": "{count}",
  "shortcut.check": "C",
  "shortcut.text": "T",
  "shortcut.select": "V",
  "shortcut.redact": "R"
};

const dictionaries: Record<Lang, Dict> = { ru, en };

let current: Lang = "en";

export function setLang(lang: Lang): void {
  current = lang;
  document.documentElement.lang = lang;
  document.querySelectorAll<HTMLElement>("[data-i18n]").forEach((el) => {
    const key = el.dataset.i18n!;
    el.textContent = t(key);
  });
  document.querySelectorAll<HTMLElement>("[data-i18n-title]").forEach((el) => {
    const key = el.dataset.i18nTitle!;
    const label = t(key);
    el.setAttribute("aria-label", label);
    el.setAttribute("data-tip", label);
    if (el instanceof HTMLButtonElement) el.title = label;
  });
  document.querySelectorAll<HTMLElement>("[data-i18n-placeholder]").forEach((el) => {
    el.setAttribute("placeholder", t(el.dataset.i18nPlaceholder!));
  });
}

export function getLang(): Lang {
  return current;
}

export function t(key: string, vars?: Record<string, string | number>): string {
  let value = dictionaries[current][key] ?? dictionaries.en[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      value = value.replaceAll(`{${k}}`, String(v));
    }
  }
  return value;
}

export function detectLang(): Lang {
  return navigator.language?.toLowerCase().startsWith("ru") ? "ru" : "en";
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${Math.round(bytes)} ${t("size.bytes")}`;
  const units = ["size.kb", "size.mb", "size.gb"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(digits).replace(".", current === "ru" ? "," : ".")} ${t(units[unit])}`;
}

export function pluralPages(count: number): string {
  return t("status.pages", { count });
}

