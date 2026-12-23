/*!
 * Apel Group blog — data layer.
 *
 * Posts are written in Apel Admin (Websites → Apel Group → Blog) and stored in
 * Firestore at  sites/apel-group/blog.  This module reads them for blog.html
 * and blog-post.html. Only posts whose status is "published" are ever shown.
 */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
    getFirestore, collection, query, where, getDocs, doc, getDoc,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

const SITE = 'apel-group';

// Public web config of the shared Apel Firebase project (same as gallery.html / index.html).
const app = initializeApp({
    apiKey:            'AIzaSyDLoY1NqbQebgzcMiQlWUGXdjsJV6fmCJk',
    authDomain:        'apel-website-de6aa.firebaseapp.com',
    projectId:         'apel-website-de6aa',
    storageBucket:     'apel-website-de6aa.firebasestorage.app',
    messagingSenderId: '834884416615',
    appId:             '1:834884416615:web:312448749347f7fa0b10c2',
}, 'apel-blog'); // named app: never clashes with other Firebase code on the page
const db = getFirestore(app);

// ── small helpers ────────────────────────────────────────────────────────────

export function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, c =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Only ever allow these URL schemes (blocks javascript:, data:, etc.)
export function safeUrl(value, schemes = ['https:', 'http:']) {
    if (!value || typeof value !== 'string') return null;
    try {
        const u = new URL(value.trim(), location.href);
        return schemes.includes(u.protocol) ? u.href : null;
    } catch { return null; }
}

// When the post went live, in ms. Falls back to when it was created.
export function postTime(post) {
    const published = Date.parse(post.publishedAt);
    if (!Number.isNaN(published)) return published;
    return post.createdAt && typeof post.createdAt.toMillis === 'function' ? post.createdAt.toMillis() : 0;
}

export function formatDate(post) {
    const t = postTime(post);
    return t ? new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
}

// The first tag doubles as the category label on cards (e.g. "Market Update").
export function categoryOf(post) {
    return (Array.isArray(post.tags) && post.tags[0]) || 'Blog';
}

export function postUrl(id) {
    return 'blog-post.html?id=' + encodeURIComponent(id);
}

// ── data ─────────────────────────────────────────────────────────────────────

// Newest first. Filters on status only (a single-field query needs no index) and
// sorts here, so a post is never dropped just because it lacks a publishedAt.
export async function getPublishedPosts() {
    const snap = await getDocs(query(collection(db, 'sites', SITE, 'blog'), where('status', '==', 'published')));
    return snap.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .sort((a, b) => postTime(b) - postTime(a));
}

// null if it doesn't exist or isn't published (drafts are never shown).
export async function getPost(id) {
    if (!id) return null;
    const snap = await getDoc(doc(db, 'sites', SITE, 'blog', id));
    if (!snap.exists()) return null;
    const post = { id: snap.id, ...snap.data() };
    return post.status === 'published' ? post : null;
}

// ── safe rendering of post bodies ────────────────────────────────────────────
// Post bodies are HTML from the admin's editor. Rather than inject them raw we
// rebuild them from an allowlist: only the tags/attributes below survive.

const ALLOWED_TAGS = new Set([
    'P', 'BR', 'HR', 'H1', 'H2', 'H3', 'H4', 'STRONG', 'B', 'EM', 'I', 'U', 'S',
    'UL', 'OL', 'LI', 'BLOCKQUOTE', 'A', 'IMG', 'CODE', 'PRE',
]);
// Dropped together with everything inside them.
const DROP_TAGS = new Set([
    'SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'FORM', 'INPUT', 'BUTTON',
    'TEXTAREA', 'SELECT', 'LINK', 'META', 'BASE', 'SVG', 'MATH', 'TEMPLATE', 'NOSCRIPT',
]);

function copyNode(node, dest) {
    for (const child of node.childNodes) {
        if (child.nodeType === Node.TEXT_NODE) {
            dest.appendChild(document.createTextNode(child.nodeValue));
            continue;
        }
        if (child.nodeType !== Node.ELEMENT_NODE) continue;

        const tag = child.tagName;
        if (DROP_TAGS.has(tag)) continue;
        if (!ALLOWED_TAGS.has(tag)) { copyNode(child, dest); continue; } // unknown tag: keep its text, drop the tag

        const el = document.createElement(tag.toLowerCase());
        if (tag === 'A') {
            const href = safeUrl(child.getAttribute('href'), ['https:', 'http:', 'mailto:', 'tel:']);
            if (href) {
                el.href = href;
                el.target = '_blank';
                el.rel = 'noopener noreferrer';
            }
        } else if (tag === 'IMG') {
            const src = safeUrl(child.getAttribute('src'), ['https:', 'http:']);
            if (!src) continue;
            el.src = src;
            el.alt = child.getAttribute('alt') || '';
            el.loading = 'lazy';
        }
        copyNode(child, el);
        dest.appendChild(el);
    }
}

// Returns a DocumentFragment that is safe to append.
export function sanitizeToFragment(html) {
    const parsed = new DOMParser().parseFromString('<body>' + (html || '') + '</body>', 'text/html'); // inert: nothing runs or loads
    const frag = document.createDocumentFragment();
    copyNode(parsed.body, frag);
    return frag;
}
