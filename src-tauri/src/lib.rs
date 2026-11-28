#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod pdf_engine;

use std::collections::{HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use pdf_engine::{
    build_pdf, compress_pdf, inspect_document, load_document, PageSpec, SaveSpec, SourceEntry,
    SourceInfo,
};
use serde::Serialize;
use tauri::{Manager, State};

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct SaveResult {
    path: String,
    size: u64,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PreviewInfo {
    token: String,
    size: u64,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct InspectIssue {
    path: String,
    message: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct InspectResult {
    sources: Vec<SourceInfo>,
    issues: Vec<InspectIssue>,
}

struct PreviewEntry {
    token: String,
    path: PathBuf,
}

#[derive(Clone)]
struct AppState {
    sources: Arc<Mutex<HashMap<String, SourceEntry>>>,
    previews: Arc<Mutex<VecDeque<PreviewEntry>>>,
    cache_dir: PathBuf,
    startup_file: Arc<Mutex<Option<String>>>,
}

impl AppState {
    fn new(cache_dir: PathBuf, startup_file: Option<String>) -> Self {
        let _ = std::fs::create_dir_all(&cache_dir);
        Self {
            sources: Arc::new(Mutex::new(HashMap::new())),
            previews: Arc::new(Mutex::new(VecDeque::new())),
            cache_dir,
            startup_file: Arc::new(Mutex::new(startup_file)),
        }
    }

    fn preview_path(&self, token: &str) -> Option<PathBuf> {
        let previews = self.previews.lock().ok()?;
        previews
            .iter()
            .find(|entry| entry.token == token)
            .map(|entry| entry.path.clone())
    }

    fn register_preview(&self, path: PathBuf) -> (String, u64) {
        let token = uuid::Uuid::new_v4().to_string();
        let size = std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
        if let Ok(mut previews) = self.previews.lock() {
            previews.push_back(PreviewEntry {
                token: token.clone(),
                path,
            });
            while previews.len() > 10 {
                if let Some(old) = previews.pop_front() {
                    let _ = std::fs::remove_file(old.path);
                }
            }
        }
        (token, size)
    }
}

#[tauri::command]
fn force_quit(app: tauri::AppHandle) {
    app.exit(0);
}

#[tauri::command]
fn startup_file(state: State<'_, AppState>) -> Option<String> {
    state
        .startup_file
        .lock()
        .ok()
        .and_then(|mut file| file.take())
}

#[tauri::command]
async fn inspect_pdfs(paths: Vec<String>, state: State<'_, AppState>) -> Result<InspectResult, String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut sources = Vec::new();
        let mut issues = Vec::new();
        for raw in paths {
            let path = PathBuf::from(&raw);
            match inspect_document(&path) {
                Ok(entry) => {
                    let id = uuid::Uuid::new_v4().to_string();
                    let info = SourceInfo {
                        id: id.clone(),
                        name: entry.name.clone(),
                        path: entry.path.to_string_lossy().to_string(),
                        size: entry.size,
                        page_count: entry.pages.len(),
                        pages: entry.pages.clone(),
                    };
                    if let Ok(mut store) = state.sources.lock() {
                        store.insert(id, entry);
                    }
                    sources.push(info);
                }
                Err(err) => issues.push(InspectIssue {
                    path: raw,
                    message: err.to_string(),
                }),
            }
        }
        Ok(InspectResult { sources, issues })
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
fn read_source(id: String, state: State<'_, AppState>) -> Result<tauri::ipc::Response, String> {
    let path = {
        let sources = state.sources.lock().map_err(|_| "state lock failed".to_string())?;
        sources
            .get(&id)
            .map(|entry| entry.path.clone())
            .ok_or_else(|| "source is not available".to_string())?
    };
    let bytes = std::fs::read(path).map_err(|err| err.to_string())?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
async fn save_document(
    spec: SaveSpec,
    dest: String,
    state: State<'_, AppState>,
) -> Result<SaveResult, String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = {
            let sources = state.sources.lock().map_err(|_| "state lock failed".to_string())?;
            build_pdf(&spec, &sources).map_err(|err| err.to_string())?
        };
        let path = PathBuf::from(&dest);
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|err| err.to_string())?;
        }
        std::fs::write(&path, &bytes).map_err(|err| err.to_string())?;
        Ok(SaveResult {
            path: dest,
            size: bytes.len() as u64,
        })
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
async fn assemble_preview(
    spec: SaveSpec,
    state: State<'_, AppState>,
) -> Result<PreviewInfo, String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = {
            let sources = state.sources.lock().map_err(|_| "state lock failed".to_string())?;
            build_pdf(&spec, &sources).map_err(|err| err.to_string())?
        };
        let path = state.cache_dir.join(format!("preview-{}.pdf", uuid::Uuid::new_v4()));
        std::fs::write(&path, &bytes).map_err(|err| err.to_string())?;
        let (token, size) = state.register_preview(path);
        Ok(PreviewInfo { token, size })
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
async fn compress_preview(
    token: String,
    quality: u8,
    max_dim: u32,
    state: State<'_, AppState>,
) -> Result<PreviewInfo, String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let input = state
            .preview_path(&token)
            .ok_or_else(|| "preview has expired".to_string())?;
        let output = state.cache_dir.join(format!("compressed-{}.pdf", uuid::Uuid::new_v4()));
        let quality = quality.clamp(20, 95);
        compress_pdf(&input, &output, quality, max_dim).map_err(|err| err.to_string())?;
        let (token, size) = state.register_preview(output);
        Ok(PreviewInfo { token, size })
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
async fn save_preview(
    token: String,
    dest: String,
    state: State<'_, AppState>,
) -> Result<SaveResult, String> {
    let state = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let input = state
            .preview_path(&token)
            .ok_or_else(|| "preview has expired".to_string())?;
        let path = PathBuf::from(&dest);
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|err| err.to_string())?;
        }
        std::fs::copy(&input, &path).map_err(|err| err.to_string())?;
        let size = std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
        Ok(SaveResult { path: dest, size })
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
async fn source_file_size(path: String) -> Result<u64, String> {
    tauri::async_runtime::spawn_blocking(move || {
        std::fs::metadata(Path::new(&path))
            .map(|meta| meta.len())
            .map_err(|err| err.to_string())
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
async fn page_count(path: String) -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let doc = load_document(Path::new(&path)).map_err(|err| err.to_string())?;
        Ok(doc.get_pages().len())
    })
    .await
    .map_err(|err| err.to_string())?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let cache_dir = app
                .path()
                .app_cache_dir()
                .unwrap_or_else(|_| std::env::temp_dir())
                .join("folio");
            let startup = std::env::args()
                .skip(1)
                .find(|arg| {
                    !arg.starts_with('-')
                        && Path::new(arg)
                            .extension()
                            .map(|ext| ext.eq_ignore_ascii_case("pdf"))
                            .unwrap_or(false)
                });
            app.manage(AppState::new(cache_dir, startup));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            force_quit,
            startup_file,
            inspect_pdfs,
            read_source,
            save_document,
            assemble_preview,
            compress_preview,
            save_preview,
            source_file_size,
            page_count
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[allow(dead_code)]
fn unused_page_spec_marker(_spec: &PageSpec) {}
