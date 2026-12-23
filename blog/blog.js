// Public blog engine: renders the post list / a single post from posts.js
// plus anything published locally through the editor, and hash-routes
// between them (#/ = list, #/some-slug = a post). No build step, no backend.
import { POSTS as SEED_POSTS } from "./posts.js";

const LOCAL_KEY = "gm_blog_local_posts_v1";

function getLocalPosts() {
  try { return JSON.parse(localStorage.getItem(LOCAL_KEY) || "[]"); }
  catch { return []; }
}
function saveLocalPosts(posts) {
  localStorage.setItem(LOCAL_KEY, JSON.stringify(posts));
}

function getPublicPosts() {
  const local = getLocalPosts().filter((p) => p.status === "published");
  const map = new Map();
  [...SEED_POSTS, ...local].forEach((p) => map.set(p.slug, p)); // local wins on slug clash
  return [...map.values()].sort((a, b) => (a.date < b.date ? 1 : -1));
}

// Only on the browser a post was written in: its files may not be committed yet.
function useLocalUploads(root) {
  import("./uploads.js").then((m) => m.showLocalUploads(root)).catch(() => {});
}

/* ---------------- tiny markdown-lite ---------------- */
function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
const URL_RE = String.raw`(?:https?:\/\/[^\s)]+|blog\/uploads\/[A-Za-z0-9._-]+)`;
// A caption or label may itself contain [brackets], e.g. "Figure [1]".
const IMAGE_RE = new RegExp(String.raw`!\[((?:\[[^\[\]]*\]|[^\]])*)\]\((${URL_RE})\)`, "g");
const IMAGE_LINE_RE = new RegExp(String.raw`^!\[((?:(?!\]\(|!\[).)*)\]\((${URL_RE})\)$`);
const FILE_RE = /\[((?:\[[^\[\]]*\]|[^\]])+)\]\((blog\/uploads\/[A-Za-z0-9._-]+)\)/g;
const FILE_LINE_RE = /^\[((?:\[[^\[\]]*\]|[^\]])+)\]\((blog\/uploads\/[A-Za-z0-9._-]+)\)$/;

function fileExt(path) { return path.slice(path.lastIndexOf(".") + 1).toLowerCase(); }
// PDFs open in a new tab; other documents download.
function fileLinkHTML(label, path) {
  return `<a href="${path}" ${fileExt(path) === "pdf" ? 'target="_blank" rel="noopener"' : "download"}>${label}</a>`;
}
function figureHTML(caption, src) {
  const text = escapeHtml(caption);
  return `<figure class="post-figure"><img src="${escapeHtml(src)}" alt="${text}" />${text ? `<figcaption>${text}</figcaption>` : ""}</figure>`;
}
function inline(s) {
  let out = escapeHtml(s);
  out = out.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/\*(.+?)\*/g, "<em>$1</em>");
  out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
  out = out.replace(IMAGE_RE, '<img src="$2" alt="$1" />');
  out = out.replace(FILE_RE, (_, label, path) => fileLinkHTML(label, path));
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  return out;
}
function renderMarkdownLite(src) {
  const lines = String(src || "").replace(/\r\n/g, "\n").split("\n");
  const out = [];
  let list = [], para = [];
  const flushPara = () => { if (para.length) { out.push(`<p>${inline(para.join(" "))}</p>`); para = []; } };
  const flushList = () => { if (list.length) { out.push(`<ul>${list.map((i) => `<li>${inline(i)}</li>`).join("")}</ul>`); list = []; } };

  lines.forEach((raw) => {
    const line = raw.trim();
    if (!line) { flushPara(); flushList(); return; }
    const image = line.match(IMAGE_LINE_RE);
    if (image) { flushPara(); flushList(); out.push(figureHTML(image[1], image[2])); return; }
    const file = line.match(FILE_LINE_RE);
    if (file) { flushPara(); flushList(); out.push(`<p class="post-file">${fileLinkHTML(escapeHtml(file[1]), file[2])}<span>${fileExt(file[2])}</span></p>`); return; }
    if (line.startsWith("## ")) { flushPara(); flushList(); out.push(`<h3>${inline(line.slice(3))}</h3>`); return; }
    if (line.startsWith("# ")) { flushPara(); flushList(); out.push(`<h2>${inline(line.slice(2))}</h2>`); return; }
    if (line.startsWith("- ")) { flushPara(); list.push(line.slice(2)); return; }
    flushList(); para.push(line);
  });
  flushPara(); flushList();
  return out.join("\n");
}

// The first image on a line of its own is the post's cover: it is shown above
// the title and on the post's card, and left out of the body.
function splitCover(body) {
  const lines = String(body || "").replace(/\r\n/g, "\n").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const image = lines[i].trim().match(IMAGE_LINE_RE);
    if (image) {
      lines[i] = "";
      return { cover: { caption: image[1], src: image[2] }, body: lines.join("\n") };
    }
  }
  return { cover: null, body };
}

// Links that aren't part of a sentence or a bullet are shown under the title and
// left out of the body: links (or plain web addresses) on a line of their own, and
// links that follow the last sentence of the post.
const LINK_LINE_RE = /^\[[^\]]+\]\(https?:\/\/[^\s)]+\)$/;
const URL_LINE_RE = /^https?:\/\/[^\s()[\]*`]+$/;
const LAST_LINKS_RE = /^(.*?\S)(\s*)((?:\[[^\]]+\]\(https?:\/\/[^\s)]+\)\s*)+)\.?$/;
function splitLinks(body) {
  const lines = String(body || "").replace(/\r\n/g, "\n").split("\n").map((l) => l.trim());
  const isLink = (l) => LINK_LINE_RE.test(l) || URL_LINE_RE.test(l);
  const isProse = (l) => !!l && !isLink(l) && !/^(# |## |- )/.test(l) && !IMAGE_LINE_RE.test(l) && !FILE_LINE_RE.test(l);
  const links = [];

  // "Last sentence. [link](…)", or a link stuck straight onto the last word.
  let last = lines.length - 1;
  while (last >= 0 && (!lines[last] || isLink(lines[last]) || IMAGE_LINE_RE.test(lines[last]) || FILE_LINE_RE.test(lines[last]))) last--;
  let trailing = [];
  if (last >= 0 && isProse(lines[last])) {
    const m = lines[last].match(LAST_LINKS_RE);
    if (m && (/[.!?…]["'”’)]?$/.test(m[1]) || (!m[2] && /[\p{L}\p{N}]$/u.test(m[1])))) {
      lines[last] = m[1];
      trailing = m[3].match(/\[[^\]]+\]\([^)]+\)/g);
    }
  }

  for (let i = 0; i < lines.length; i++) {
    if (i === last) links.push(...trailing);
    if (!isLink(lines[i])) continue;
    let end = i;
    while (end + 1 < lines.length && isLink(lines[end + 1])) end++;
    const before = lines[i - 1], after = lines[end + 1];
    // A sentence that leads into the link, or carries on after it, keeps it.
    const partOfSentence = (isProse(before) && /[,:;]$/.test(before)) || (isProse(after) && !/^["'“‘*(]*\p{Lu}/u.test(after));
    if (!partOfSentence) {
      for (let j = i; j <= end; j++) {
        links.push(LINK_LINE_RE.test(lines[j]) ? lines[j] : `[${lines[j].replace(/^https?:\/\//, "")}](${lines[j]})`);
        lines[j] = "";
      }
    }
    i = end;
  }
  return { links, body: links.length ? lines.join("\n") : body };
}

/* ---------------- rendering ---------------- */
function formatDate(d) {
  try { return new Date(`${d}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }); }
  catch { return d; }
}
function tagsHTML(tags) {
  return (tags || []).map((t) => `<span class="post-tag">${escapeHtml(t)}</span>`).join("");
}
function postCardHTML(p) {
  const href = `#/${encodeURIComponent(p.slug)}`;
  const { cover } = splitCover(p.body);
  return `
  <article class="post-card reveal is-in">${cover ? `
    <a class="post-card__cover" href="${href}" tabindex="-1" aria-hidden="true"><img src="${escapeHtml(cover.src)}" alt="" /></a>` : ""}
    <p class="post-card__meta"><time datetime="${p.date}">${formatDate(p.date)}</time></p>
    <h3><a href="${href}">${escapeHtml(p.title)}</a></h3>
    <p class="post-card__excerpt">${escapeHtml(p.excerpt)}</p>
    <div class="post-card__tags">${tagsHTML(p.tags)}</div>
    <a class="post-card__read" href="${href}">Read the piece &rarr;</a>
  </article>`;
}
function postDetailHTML(p) {
  const { cover, body: withoutCover } = splitCover(p.body);
  const { links, body } = splitLinks(withoutCover);
  return `
  <article class="post-detail reveal is-in">
    <a class="post-detail__back" href="#/">&larr; All posts</a>${cover ? `
    <div class="post-detail__cover">${figureHTML(cover.caption, cover.src)}</div>` : ""}
    <p class="post-detail__meta"><time datetime="${p.date}">${formatDate(p.date)}</time></p>
    <h1>${escapeHtml(p.title)}</h1>${links.length ? `
    <p class="post-detail__links">${links.map(inline).join("")}</p>` : ""}
    <div class="post-detail__tags">${tagsHTML(p.tags)}</div>
    <div class="post-detail__body">${renderMarkdownLite(body)}</div>
    <a class="post-detail__back post-detail__back--bottom" href="#/">&larr; All posts</a>
  </article>`;
}

function renderList(root) {
  const posts = getPublicPosts();
  if (!posts.length) {
    root.innerHTML = `
      <div class="blog-empty reveal is-in">
        <h3>New writing is on the way</h3>
        <p>Nothing published yet — check back soon, or follow along on
          <a href="https://www.linkedin.com/in/gerald-munetsi-566496219/" target="_blank" rel="noopener">LinkedIn</a>
          in the meantime.</p>
      </div>`;
    return;
  }
  root.innerHTML = `<div class="post-grid">${posts.map(postCardHTML).join("")}</div>`;
  if (getLocalPosts().length) useLocalUploads(root);
}
function renderDetail(root, slug) {
  const post = getPublicPosts().find((p) => p.slug === slug);
  if (!post) {
    root.innerHTML = `<div class="blog-empty reveal is-in"><h3>Post not found</h3><p><a href="#/">&larr; Back to all posts</a></p></div>`;
    return;
  }
  root.innerHTML = postDetailHTML(post);
  if (getLocalPosts().some((p) => p.slug === slug)) useLocalUploads(root);
}
function route() {
  const root = document.getElementById("blogRoot");
  if (!root) return;
  const slug = decodeURIComponent(location.hash.replace(/^#\/?/, ""));
  if (slug) renderDetail(root, slug); else renderList(root);
  root.scrollIntoView({ block: "start" });
}
window.addEventListener("hashchange", route);
document.addEventListener("DOMContentLoaded", route);

/* ================================================================
   Not part of the public site: a keyboard-only way in for Gerald.
   No link, no button, no menu entry — nothing here for a reader
   to find or click.
   ================================================================ */
const held = new Set();
let promptOpen = false;

window.addEventListener("keydown", (e) => {
  const el = document.activeElement;
  const editable = el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
  if (editable) return;
  held.add(e.key.toLowerCase());
  if (e.ctrlKey && held.has("g") && held.has("m")) {
    held.clear();
    tryUnlock();
  }
});
window.addEventListener("keyup", (e) => held.delete(e.key.toLowerCase()));
window.addEventListener("blur", () => held.clear());

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// SHA-256 of the access phrase — the phrase itself lives nowhere in this repo.
const ADMIN_HASH = "e008193cf5608b42c95c70582867dd49af681ae7081e12c7877c521fb938df88";

async function tryUnlock() {
  if (promptOpen || document.getElementById("gmAdminModal")) return;
  promptOpen = true;
  const pass = window.prompt("Access phrase:");
  promptOpen = false;
  if (!pass) return;
  const hash = await sha256Hex(pass);
  if (hash !== ADMIN_HASH) return; // wrong phrase: fail silently, no hint given
  const mod = await import("./admin.js");
  mod.openEditor({ getLocalPosts, saveLocalPosts, seedPosts: SEED_POSTS, rerender: route });
}
