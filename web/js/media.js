// Photos: shrink in the browser, upload, build links, delete.
//
// Every club uses this one file for photos, so moving storage from
// Supabase to Cloudflare R2 later only means changing the three
// functions at the bottom (upload, publicUrl, remove).
import { sb } from "./core.js";
import { isSample, samplePhoto } from "./sample.js";

// "full"  = shown in the viewer and downloaded. Big and sharp, but far
//           smaller than the phone's original file.
// "thumb" = small picture for the grid, loads fast on slow data.
export const SIZES = {
  full: { maxEdge: 2560, quality: 0.86 },
  thumb: { maxEdge: 520, quality: 0.74 },
};
export const MAX_PHOTOS_PER_POST = 10;
const BUCKET = "media";
const YEAR = "31536000"; // files never change, so browsers may keep them a year

let webpOK;
async function canEncodeWebp() {
  if (webpOK !== undefined) return webpOK;
  const c = document.createElement("canvas");
  c.width = c.height = 2;
  const blob = await new Promise((r) => c.toBlob(r, "image/webp", 0.8));
  webpOK = blob?.type === "image/webp";
  return webpOK;
}

async function decode(file) {
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    // Fallback for older browsers.
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

async function encode(source, { maxEdge, quality }) {
  const w0 = source.width, h0 = source.height;
  const scale = Math.min(1, maxEdge / Math.max(w0, h0));
  const w = Math.round(w0 * scale), h = Math.round(h0 * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, w, h);
  const type = (await canEncodeWebp()) ? "image/webp" : "image/jpeg";
  const blob = await new Promise((r) => canvas.toBlob(r, type, quality));
  if (!blob) throw new Error("Could not process this photo.");
  return { blob, width: w, height: h, type };
}

// Turn one chosen photo into { full, thumb } ready to upload.
export async function preparePhoto(file) {
  if (!file.type.startsWith("image/")) throw new Error(`${file.name} is not a photo.`);
  let source;
  try {
    source = await decode(file);
  } catch {
    throw new Error(`${file.name}: this photo format can't be opened here. Use JPG or PNG.`);
  }
  const full = await encode(source, SIZES.full);
  const thumb = await encode(source, SIZES.thumb);
  source.close?.();
  return { name: file.name, originalBytes: file.size, full, thumb };
}

export function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

// ------------------------------------------------------------------
// Storage provider (Supabase Storage today)
// ------------------------------------------------------------------

export async function upload(path, blob) {
  const { error } = await sb.storage.from(BUCKET).upload(path, blob, {
    cacheControl: YEAR,
    contentType: blob.type,
    upsert: false,
  });
  if (error) throw error;
  return path;
}

export function publicUrl(path) {
  if (!path) return "";
  if (isSample) return samplePhoto(path);
  return sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

export async function remove(paths) {
  const list = paths.filter(Boolean);
  if (!list.length) return;
  const { error } = await sb.storage.from(BUCKET).remove(list);
  if (error) throw error;
}

// Save a file to the phone/computer instead of opening it.
export async function downloadUrl(url, filename) {
  const res = await fetch(url);
  if (!res.ok) throw new Error("Download failed");
  saveBlob(await res.blob(), filename);
}

export function saveBlob(blob, filename) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export function safeFileName(text) {
  return (text || "kcms").replace(/[^\p{L}\p{N} ._-]+/gu, "").trim().replace(/\s+/g, "-").slice(0, 60) || "kcms";
}
