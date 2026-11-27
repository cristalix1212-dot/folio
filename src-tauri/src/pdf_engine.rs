use std::collections::HashMap;
use std::io::Cursor;
use std::path::{Path, PathBuf};

use base64::Engine;
use image::{DynamicImage, GenericImageView, GrayImage, ImageFormat, RgbImage};
use lopdf::content::{Content, Operation};
use lopdf::{Dictionary, Document, Object, ObjectId, Stream};
use serde::{Deserialize, Serialize};

const MAX_RASTER_PIXELS: u64 = 40_000_000;
const MAX_COMPRESS_PIXELS: u64 = 60_000_000;

#[derive(Debug, thiserror::Error)]
pub enum EngineError {
    #[error("password required")]
    Password,
    #[error("not a PDF document")]
    NotPdf,
    #[error("page {0} is out of range")]
    BadPage(usize),
    #[error("source {0} is not available")]
    MissingSource(String),
    #[error("invalid image: {0}")]
    Image(String),
    #[error("PDF error: {0}")]
    Pdf(String),
    #[error("I/O error: {0}")]
    Io(String),
}

impl From<lopdf::Error> for EngineError {
    fn from(value: lopdf::Error) -> Self {
        EngineError::Pdf(value.to_string())
    }
}

impl From<std::io::Error> for EngineError {
    fn from(value: std::io::Error) -> Self {
        EngineError::Io(value.to_string())
    }
}

impl From<image::ImageError> for EngineError {
    fn from(value: image::ImageError) -> Self {
        EngineError::Image(value.to_string())
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PageInfo {
    pub width: f64,
    pub height: f64,
    pub rotation: i32,
}

#[derive(Debug, Clone)]
pub struct SourceEntry {
    pub path: PathBuf,
    pub name: String,
    pub size: u64,
    pub pages: Vec<PageInfo>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceInfo {
    pub id: String,
    pub name: String,
    pub path: String,
    pub size: u64,
    pub page_count: usize,
    pub pages: Vec<PageInfo>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PageSpec {
    #[serde(default)]
    pub source_id: String,
    #[serde(default)]
    pub page_index: usize,
    pub rotation: i32,
    #[serde(default)]
    pub raster_png: Option<String>,
    #[serde(default)]
    pub raster_width: Option<f64>,
    #[serde(default)]
    pub raster_height: Option<f64>,
    #[serde(default)]
    pub overlay_png: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveSpec {
    pub pages: Vec<PageSpec>,
}

pub fn load_document(path: &Path) -> Result<Document, EngineError> {
    let mut doc = Document::load(path).map_err(|err| match err {
        lopdf::Error::IO(_) => EngineError::Io(err.to_string()),
        _ => EngineError::Pdf(err.to_string()),
    })?;
    if doc.is_encrypted() {
        doc.decrypt("").map_err(|_| EngineError::Password)?;
    }
    if doc.get_pages().is_empty() {
        return Err(EngineError::NotPdf);
    }
    Ok(doc)
}

pub fn inspect_document(path: &Path) -> Result<SourceEntry, EngineError> {
    let doc = load_document(path)?;
    let mut pages = Vec::with_capacity(doc.get_pages().len());
    for (_, page_id) in doc.get_pages() {
        let media = inherited_page(&doc, page_id, b"MediaBox")
            .and_then(|obj| resolve(&doc, obj))
            .and_then(box_from_object);
        let (width, height) = media.unwrap_or((612.0, 792.0));
        let rotation = inherited_page(&doc, page_id, b"Rotate")
            .and_then(|obj| resolve(&doc, obj))
            .and_then(|obj| obj.as_i64().ok())
            .map(normalize_rotation)
            .unwrap_or(0);
        pages.push(PageInfo {
            width: width.abs(),
            height: height.abs(),
            rotation,
        });
    }
    let meta = std::fs::metadata(path)?;
    let name = path
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "document.pdf".into());
    Ok(SourceEntry {
        path: path.to_path_buf(),
        name,
        size: meta.len(),
        pages,
    })
}

fn inherited_page<'a>(doc: &'a Document, page_id: ObjectId, key: &[u8]) -> Option<&'a Object> {
    let mut current = page_id;
    for _ in 0..32 {
        let dict = doc.get_dictionary(current).ok()?;
        if let Ok(value) = dict.get(key) {
            return Some(value);
        }
        let parent = dict.get(b"Parent").ok()?.as_reference().ok()?;
        current = parent;
    }
    None
}

fn resolve<'a>(doc: &'a Document, object: &'a Object) -> Option<&'a Object> {
    if object.as_reference().is_ok() {
        doc.dereference(object).ok().map(|(_, value)| value)
    } else {
        Some(object)
    }
}

fn box_from_object(object: &Object) -> Option<(f64, f64)> {
    let array = object.as_array().ok()?;
    if array.len() != 4 {
        return None;
    }
    let x1 = object_number(&array[0])?;
    let y1 = object_number(&array[1])?;
    let x2 = object_number(&array[2])?;
    let y2 = object_number(&array[3])?;
    Some(((x2 - x1).abs(), (y2 - y1).abs()))
}

fn object_number(object: &Object) -> Option<f64> {
    match object {
        Object::Integer(value) => Some(*value as f64),
        Object::Real(value) => Some(*value as f64),
        _ => None,
    }
}

fn normalize_rotation(value: i64) -> i32 {
    let rem = value.rem_euclid(360);
    match rem {
        0..=44 => 0,
        45..=134 => 90,
        135..=224 => 180,
        225..=314 => 270,
        _ => 0,
    }
}

pub fn build_pdf(
    spec: &SaveSpec,
    sources: &HashMap<String, SourceEntry>,
) -> Result<Vec<u8>, EngineError> {
    if spec.pages.is_empty() {
        return Err(EngineError::BadPage(0));
    }

    let mut docs: HashMap<String, Document> = HashMap::new();
    for page in &spec.pages {
        if page.raster_png.is_none() && !docs.contains_key(&page.source_id) {
            let entry = sources
                .get(&page.source_id)
                .ok_or_else(|| EngineError::MissingSource(page.source_id.clone()))?;
            docs.insert(page.source_id.clone(), load_document(&entry.path)?);
        }
    }

    let mut out = Document::new();
    out.version = "1.7".into();
    let pages_id = out.new_object_id();
    let catalog_id = out.new_object_id();
    let mut kids: Vec<Object> = Vec::with_capacity(spec.pages.len());

    for page_spec in &spec.pages {
        let page_id = if let Some(raster) = &page_spec.raster_png {
            add_raster_page(&mut out, pages_id, raster, page_spec)?
        } else {
            let src = docs
                .get(&page_spec.source_id)
                .ok_or_else(|| EngineError::MissingSource(page_spec.source_id.clone()))?;
            let src_id = *src
                .get_pages()
                .get(&((page_spec.page_index + 1) as u32))
                .ok_or(EngineError::BadPage(page_spec.page_index + 1))?;
            add_copied_page(&mut out, src, src_id, pages_id, page_spec)?
        };
        kids.push(Object::Reference(page_id));
    }

    let mut pages_dict = Dictionary::new();
    pages_dict.set("Type", "Pages");
    pages_dict.set("Kids", kids);
    pages_dict.set("Count", spec.pages.len() as i64);
    out.objects.insert(pages_id, Object::Dictionary(pages_dict));

    let mut catalog = Dictionary::new();
    catalog.set("Type", "Catalog");
    catalog.set("Pages", pages_id);
    out.objects.insert(catalog_id, Object::Dictionary(catalog));

    out.trailer.set("Root", catalog_id);

    out.compress();
    out.prune_objects();
    out.renumber_objects();

    let mut buffer = Vec::new();
    out.save_modern(&mut buffer)?;
    Ok(buffer)
}

fn add_raster_page(
    out: &mut Document,
    parent: ObjectId,
    raster_data: &str,
    spec: &PageSpec,
) -> Result<ObjectId, EngineError> {
    let bytes = decode_data_url(raster_data)?;
    let image = image::load_from_memory(&bytes)?.to_rgba8();
    let (width, height) = image.dimensions();
    if width == 0 || height == 0 || (width as u64 * height as u64) > MAX_RASTER_PIXELS {
        return Err(EngineError::Image("page raster is empty or too large".into()));
    }
    let mut rgb = RgbImage::new(width, height);
    for (x, y, pixel) in image.enumerate_pixels() {
        let alpha = pixel[3] as u16;
        let blend = |channel: u8| -> u8 {
            ((channel as u16 * alpha + 255 * (255 - alpha)) / 255) as u8
        };
        rgb.put_pixel(x, y, image::Rgb([blend(pixel[0]), blend(pixel[1]), blend(pixel[2])]));
    }

    let mut jpeg = Cursor::new(Vec::new());
    let mut encoder = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpeg, 92);
    encoder.encode_image(&rgb)?;
    let jpeg = jpeg.into_inner();

    let mut image_dict = Dictionary::new();
    image_dict.set("Type", "XObject");
    image_dict.set("Subtype", "Image");
    image_dict.set("Width", width as i64);
    image_dict.set("Height", height as i64);
    image_dict.set("ColorSpace", "DeviceRGB");
    image_dict.set("BitsPerComponent", 8);
    image_dict.set("Filter", "DCTDecode");
    let image_stream = Stream::new(image_dict, jpeg);
    let image_id = out.add_object(image_stream);

    let page_width = spec
        .raster_width
        .filter(|v| *v > 0.0)
        .unwrap_or(width as f64 / 2.0);
    let page_height = spec
        .raster_height
        .filter(|v| *v > 0.0)
        .unwrap_or(height as f64 / 2.0);

    let content = Content {
        operations: vec![
            Operation::new("q", vec![]),
            Operation::new(
                "cm",
                vec![
                    page_width.into(),
                    0.into(),
                    0.into(),
                    page_height.into(),
                    0.into(),
                    0.into(),
                ],
            ),
            Operation::new("Do", vec!["Raster".into()]),
            Operation::new("Q", vec![]),
        ],
    };
    let content_id = out.add_object(Stream::new(Dictionary::new(), content.encode()?));

    let mut xobjects = Dictionary::new();
    xobjects.set("Raster", image_id);
    let mut resources = Dictionary::new();
    resources.set("XObject", xobjects);

    let mut page = Dictionary::new();
    page.set("Type", "Page");
    page.set("Parent", parent);
    page.set("MediaBox", vec![0.into(), 0.into(), page_width.into(), page_height.into()]);
    page.set("Resources", resources);
    page.set("Contents", content_id);
    page.set("Rotate", 0);
    let page_id = out.add_object(page);
    if let Some(overlay) = &spec.overlay_png {
        add_overlay(out, page_id, overlay, &0, page_width, page_height)?;
    }
    Ok(page_id)
}

fn add_copied_page(
    out: &mut Document,
    src: &Document,
    src_id: ObjectId,
    parent: ObjectId,
    spec: &PageSpec,
) -> Result<ObjectId, EngineError> {
    let mut map: HashMap<ObjectId, ObjectId> = HashMap::new();
    let new_page_id = out.new_object_id();
    map.insert(src_id, new_page_id);
    out.objects.insert(new_page_id, Object::Null);

    let src_dict = src.get_dictionary(src_id)?.clone();
    let (width, height) = inherited_page(src, src_id, b"MediaBox")
        .and_then(|obj| resolve(src, obj))
        .and_then(box_from_object)
        .unwrap_or((612.0, 792.0));

    let mut page = Dictionary::new();
    page.set("Type", "Page");
    page.set("Parent", parent);
    page.set(
        "MediaBox",
        vec![0.into(), 0.into(), width.into(), height.into()],
    );
    page.set("Rotate", normalize_rotation(spec.rotation as i64));

    if let Some(crop) = src_dict.get(b"CropBox").ok() {
        let copied = copy_object(src, crop, out, &mut map);
        page.set("CropBox", copied);
    }

    for key in [
        b"Resources".as_slice(),
        b"Contents".as_slice(),
        b"Group".as_slice(),
        b"UserUnit".as_slice(),
        b"Trans".as_slice(),
        b"Thumb".as_slice(),
        b"BleedBox".as_slice(),
        b"TrimBox".as_slice(),
        b"ArtBox".as_slice(),
    ] {
        if let Ok(value) = src_dict.get(key) {
            let copied = copy_object(src, value, out, &mut map);
            page.set(key, copied);
        } else if key == b"Contents" {
            let empty = out.add_object(Stream::new(Dictionary::new(), Vec::new()));
            page.set("Contents", empty);
        } else if key == b"Resources" {
            if let Some(resources) = inherited_page(src, src_id, b"Resources") {
                let copied = copy_object(src, resources, out, &mut map);
                page.set("Resources", copied);
            } else {
                page.set("Resources", Dictionary::new());
            }
        }
    }

    if let Ok(annots) = src_dict.get(b"Annots") {
        if let Ok(array) = annots.as_array() {
            let mut copied_annots = Vec::new();
            for annot in array {
                if let Ok(id) = annot.as_reference() {
                    if let Ok(annot_dict) = src.get_dictionary(id) {
                        let sanitized = copy_annot(src, annot_dict, out, &mut map);
                        copied_annots.push(sanitized);
                    }
                }
            }
            if !copied_annots.is_empty() {
                page.set("Annots", copied_annots);
            }
        }
    }

    // Pages must not point at the old page tree in any other way.
    page.remove(b"Parent");
    page.set("Parent", parent);

    out.objects.insert(new_page_id, Object::Dictionary(page));

    if let Some(overlay) = &spec.overlay_png {
        add_overlay(out, new_page_id, overlay, &spec.rotation, width, height)?;
    }

    Ok(new_page_id)
}

fn sanitize_key(key: &[u8]) -> bool {
    !matches!(
        key,
        b"P" | b"Parent"
            | b"Dest"
            | b"A"
            | b"Popup"
            | b"Next"
            | b"Prev"
            | b"IRT"
            | b"StructParent"
            | b"OC"
    )
}

fn copy_annot(
    src: &Document,
    dict: &Dictionary,
    out: &mut Document,
    map: &mut HashMap<ObjectId, ObjectId>,
) -> Object {
    let mut sanitized = Dictionary::new();
    for (key, value) in dict.iter() {
        if sanitize_key(key) {
            sanitized.set(key.as_slice(), copy_object(src, value, out, map));
        }
    }
    Object::Reference(out.add_object(sanitized))
}

fn copy_object(
    src: &Document,
    object: &Object,
    out: &mut Document,
    map: &mut HashMap<ObjectId, ObjectId>,
) -> Object {
    match object {
        Object::Reference(id) => {
            if let Some(mapped) = map.get(id) {
                return Object::Reference(*mapped);
            }
            let new_id = out.new_object_id();
            map.insert(*id, new_id);
            out.objects.insert(new_id, Object::Null);
            let copied = match src.get_object(*id) {
                Ok(source) => copy_object(src, source, out, map),
                Err(_) => Object::Null,
            };
            out.objects.insert(new_id, copied);
            Object::Reference(new_id)
        }
        Object::Array(items) => Object::Array(
            items
                .iter()
                .map(|item| copy_object(src, item, out, map))
                .collect(),
        ),
        Object::Dictionary(dict) => {
            let mut copied = Dictionary::new();
            for (key, value) in dict.iter() {
                copied.set(key.as_slice(), copy_object(src, value, out, map));
            }
            Object::Dictionary(copied)
        }
        Object::Stream(stream) => {
            let mut dict = Dictionary::new();
            for (key, value) in stream.dict.iter() {
                dict.set(key.as_slice(), copy_object(src, value, out, map));
            }
            Object::Stream(Stream {
                dict,
                content: stream.content.clone(),
                allows_compression: stream.allows_compression,
                start_position: None,
            })
        }
        other => other.clone(),
    }
}

fn add_overlay(
    out: &mut Document,
    page_id: ObjectId,
    overlay_data: &str,
    rotation: &i32,
    width: f64,
    height: f64,
) -> Result<(), EngineError> {
    let bytes = decode_data_url(overlay_data)?;
    let rgba = image::load_from_memory(&bytes)?.to_rgba8();
    let (img_w, img_h) = rgba.dimensions();
    if img_w == 0 || img_h == 0 || (img_w as u64 * img_h as u64) > MAX_RASTER_PIXELS {
        return Err(EngineError::Image("overlay is empty or too large".into()));
    }

    let mut rgb = Vec::with_capacity((img_w * img_h * 3) as usize);
    let mut alpha = Vec::with_capacity((img_w * img_h) as usize);
    for pixel in rgba.pixels() {
        rgb.extend_from_slice(&pixel.0[..3]);
        alpha.push(pixel.0[3]);
    }

    let mut color_dict = Dictionary::new();
    color_dict.set("Type", "XObject");
    color_dict.set("Subtype", "Image");
    color_dict.set("Width", img_w as i64);
    color_dict.set("Height", img_h as i64);
    color_dict.set("ColorSpace", "DeviceRGB");
    color_dict.set("BitsPerComponent", 8);
    color_dict.set("Interpolate", true);
    let mut color_stream = Stream::new(color_dict, rgb);
    color_stream.compress()?;
    let color_id = out.add_object(color_stream);

    let mut mask_dict = Dictionary::new();
    mask_dict.set("Type", "XObject");
    mask_dict.set("Subtype", "Image");
    mask_dict.set("Width", img_w as i64);
    mask_dict.set("Height", img_h as i64);
    mask_dict.set("ColorSpace", "DeviceGray");
    mask_dict.set("BitsPerComponent", 8);
    let mut mask_stream = Stream::new(mask_dict, alpha);
    mask_stream.compress()?;
    let mask_id = out.add_object(mask_stream);

    {
        let stream = out.get_object_mut(color_id)?.as_stream_mut()?;
        stream.dict.set("SMask", mask_id);
    }

    let name = format!("FolioOv{}", color_id.0);
    let mut resources = {
        let current = out.get_dictionary(page_id)?.get(b"Resources").ok().cloned();
        match current {
            Some(Object::Reference(id)) => out
                .get_dictionary(id)
                .map(|d| d.clone())
                .unwrap_or_default(),
            Some(Object::Dictionary(dict)) => dict,
            _ => Dictionary::new(),
        }
    };
    let mut xobjects = match resources.get(b"XObject").ok().cloned() {
        Some(Object::Reference(id)) => out
            .get_dictionary(id)
            .map(|d| d.clone())
            .unwrap_or_default(),
        Some(Object::Dictionary(dict)) => dict,
        _ => Dictionary::new(),
    };
    xobjects.set(name.as_str(), color_id);
    resources.set("XObject", xobjects);
    out.get_dictionary_mut(page_id)?
        .set("Resources", resources);

    let (a, b, c, d, e, f) = overlay_matrix(*rotation, width, height);
    let content = format!(
        "q\n{} {} {} {} {} {} cm\n/{} Do\nQ\n",
        trim_float(a),
        trim_float(b),
        trim_float(c),
        trim_float(d),
        trim_float(e),
        trim_float(f),
        name
    );
    out.add_page_contents(page_id, content.into_bytes())?;
    Ok(())
}

fn overlay_matrix(rotation: i32, width: f64, height: f64) -> (f64, f64, f64, f64, f64, f64) {
    match normalize_rotation(rotation as i64) {
        90 => (0.0, height, -width, 0.0, width, 0.0),
        180 => (-width, 0.0, 0.0, -height, width, height),
        270 => (0.0, -height, width, 0.0, 0.0, height),
        _ => (width, 0.0, 0.0, height, 0.0, 0.0),
    }
}

fn trim_float(value: f64) -> String {
    let text = format!("{value:.4}");
    text.trim_end_matches('0').trim_end_matches('.').to_string()
}

fn decode_data_url(data: &str) -> Result<Vec<u8>, EngineError> {
    let raw = data.split_once(',').map(|(_, rest)| rest).unwrap_or(data);
    base64::engine::general_purpose::STANDARD
        .decode(raw.trim())
        .map_err(|err| EngineError::Image(err.to_string()))
}

pub fn compress_pdf(
    input: &Path,
    output: &Path,
    quality: u8,
    max_dim: u32,
) -> Result<u64, EngineError> {
    let mut doc = Document::load(input)?;
    let image_ids: Vec<ObjectId> = doc
        .objects
        .iter()
        .filter_map(|(id, object)| match object {
            Object::Stream(stream) if stream.dict.get(b"Subtype").ok().and_then(|o| o.as_name().ok()) == Some(b"Image") => Some(*id),
            _ => None,
        })
        .collect();

    for id in image_ids {
        let _ = recompress_image(&mut doc, id, quality, max_dim);
    }

    doc.compress();
    doc.prune_objects();
    doc.renumber_objects();

    let mut buffer = Vec::new();
    doc.save_modern(&mut buffer)?;
    let original_size = std::fs::metadata(input)?.len();
    if buffer.len() as u64 >= original_size {
        // Nothing useful to gain: keep the already-assembled file untouched.
        std::fs::copy(input, output)?;
        return Ok(original_size);
    }
    std::fs::write(output, &buffer)?;
    Ok(buffer.len() as u64)
}

fn recompress_image(
    doc: &mut Document,
    id: ObjectId,
    quality: u8,
    max_dim: u32,
) -> Result<(), EngineError> {
    let stream = doc
        .get_object(id)?
        .as_stream()
        .map_err(|_| EngineError::Image("not a stream".into()))?;
    let dict = &stream.dict;
    if dict.has(b"SMask") || dict.has(b"Mask") {
        return Ok(());
    }
    if dict
        .get(b"ImageMask")
        .ok()
        .and_then(|v| v.as_bool().ok())
        .unwrap_or(false)
    {
        return Ok(());
    }
    let width = dict.get(b"Width").ok().and_then(|v| v.as_i64().ok()).unwrap_or(0);
    let height = dict.get(b"Height").ok().and_then(|v| v.as_i64().ok()).unwrap_or(0);
    if width <= 0 || height <= 0 || (width as u64 * height as u64) > MAX_COMPRESS_PIXELS {
        return Ok(());
    }
    if dict
        .get(b"BitsPerComponent")
        .ok()
        .and_then(|v| v.as_i64().ok())
        .unwrap_or(8)
        != 8
    {
        return Ok(());
    }
    if dict.has(b"Decode") {
        return Ok(());
    }
    let filters = stream.filters().unwrap_or_default();
    if filters.len() != 1 {
        return Ok(());
    }
    let filter = filters[0];
    let decoded: Option<DynamicImage> = match filter {
        b"DCTDecode" => image::load_from_memory_with_format(&stream.content, ImageFormat::Jpeg).ok(),
        b"FlateDecode" => {
            let data = match stream.decompressed_content() {
                Ok(data) => data,
                Err(_) => return Ok(()),
            };
            let color = dict
                .get(b"ColorSpace")
                .ok()
                .and_then(|v| v.as_name().ok());
            match color {
                Some(b"DeviceRGB") => RgbImage::from_raw(width as u32, height as u32, data)
                    .map(DynamicImage::ImageRgb8),
                Some(b"DeviceGray") => GrayImage::from_raw(width as u32, height as u32, data)
                    .map(DynamicImage::ImageLuma8),
                _ => None,
            }
        }
        _ => None,
    };
    let Some(image) = decoded else {
        return Ok(());
    };

    let (mut w, mut h) = image.dimensions();
    let mut resized = false;
    if max_dim > 0 && (w > max_dim || h > max_dim) {
        let scale = max_dim as f32 / w.max(h) as f32;
        w = ((w as f32 * scale).round() as u32).max(1);
        h = ((h as f32 * scale).round() as u32).max(1);
        resized = true;
    }
    let image = if resized {
        image.resize_exact(w, h, image::imageops::FilterType::Triangle)
    } else {
        image
    };

    let mut jpeg = Cursor::new(Vec::new());
    let mut encoder = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpeg, quality);
    encoder.encode_image(&image.to_rgb8())?;
    let jpeg = jpeg.into_inner();
    if !resized && jpeg.len() >= stream.content.len() {
        return Ok(());
    }

    let stream = doc.get_object_mut(id)?.as_stream_mut()?;
    stream.set_content(jpeg);
    stream.dict.set("Width", w as i64);
    stream.dict.set("Height", h as i64);
    stream.dict.set("ColorSpace", "DeviceRGB");
    stream.dict.set("BitsPerComponent", 8);
    stream.dict.set("Filter", "DCTDecode");
    stream.dict.remove(b"DecodeParms");
    stream.dict.remove(b"Decode");
    Ok(())
}

