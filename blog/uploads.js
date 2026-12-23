// Images and documents attached to blog posts through the editor.
//
// A post body refers to a file by path, e.g. ![Caption](blog/uploads/photo-1a2b3c.jpg).
// Until that file is committed to blog/uploads/, the copy kept here (IndexedDB,
// this browser only) is what the editor's owner sees. Visitors never load this file.

export const UPLOAD_DIR = "blog/uploads/";
export const MAX_BYTES = 25 * 1024 * 1024; // GitHub's per-file limit for browser uploads
export const IMAGE_ACCEPT = ".jpg,.jpeg,.png,.gif,.webp";
export const DOC_ACCEPT = ".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.csv,.txt,.md,.rtf,.odt,.zip";

const MAX_IMAGE_SIDE = 1600;

let dbPromise = null;
function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open("gm_blog_uploads_v1", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("files");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => { dbPromise = null; reject(req.error); };
    });
  }
  return dbPromise;
}

export async function getUpload(name) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction("files").objectStore("files").get(name);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

async function putUpload(name, blob) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("files", "readwrite");
    tx.objectStore("files").put(blob, name);
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error || new Error("Could not store the file."));
  });
}

// Names of every uploaded file a post body refers to.
export function uploadNamesIn(body) {
  return [...String(body || "").matchAll(/\]\(blog\/uploads\/([A-Za-z0-9._-]+)\)/g)].map((m) => m[1]);
}

// Shrinks large photos for the web. Re-encoding a photo also drops its hidden
// metadata, which on phone pictures often includes the GPS location.
async function prepareImage(file, ext) {
  let bitmap;
  try { bitmap = await createImageBitmap(file); }
  catch { throw new Error("this image could not be read"); }
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(bitmap.width, bitmap.height));
  if (ext === "gif" || (ext === "png" && scale === 1)) return file;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const type = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, type, 0.85));
  // Safari can't write WebP and hands back a PNG instead; keep the original then.
  return blob && blob.type === type ? blob : file;
}

// Stores one file and returns the path to use in the post body.
export async function addUpload(file, kind) {
  const dot = file.name.lastIndexOf(".");
  const ext = dot > 0 ? file.name.slice(dot + 1).toLowerCase() : "";
  const allowed = (kind === "image" ? IMAGE_ACCEPT : DOC_ACCEPT).split(",");
  if (!allowed.includes(`.${ext}`)) throw new Error(`use one of ${allowed.join(" ")}`);
  const blob = kind === "image" ? await prepareImage(file, ext) : file;
  if (blob.size > MAX_BYTES) throw new Error("it is larger than 25 MB");

  const base = file.name.slice(0, dot).normalize("NFKD").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 60) || kind;
  const id = [...crypto.getRandomValues(new Uint8Array(3))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const name = `${base}-${id}.${ext}`;
  await putUpload(name, blob);
  return UPLOAD_DIR + name;
}

// Points not-yet-committed files in a rendered post at this browser's copy.
const objectUrls = new Map();
export async function showLocalUploads(root) {
  const els = root.querySelectorAll(`img[src^="${UPLOAD_DIR}"], a[href^="${UPLOAD_DIR}"]`);
  await Promise.all([...els].map(async (el) => {
    const attr = el.tagName === "IMG" ? "src" : "href";
    const name = el.getAttribute(attr).slice(UPLOAD_DIR.length);
    if (!objectUrls.has(name)) {
      const blob = await getUpload(name);
      if (!blob) return;
      objectUrls.set(name, URL.createObjectURL(blob));
    }
    el.setAttribute(attr, objectUrls.get(name));
    if (el.hasAttribute("download")) el.setAttribute("download", name);
  }));
}
