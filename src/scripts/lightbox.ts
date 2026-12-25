/**
 * Photo lightbox — loaded on demand.
 *
 * Built on a modal <dialog>: the page behind becomes inert, focus is trapped
 * inside, Esc closes, and focus returns to the photo that opened it.
 *
 * Keys: ← → previous/next · Home/End first/last · + − 0 zoom · Esc close
 * Touch: swipe to change photo · pinch or double-tap to zoom · drag to pan
 */

type Opts = { title: string; trigger?: HTMLElement };

const css = `
html:has(dialog.lb[open]) { overflow: hidden; }
dialog.lb {
  position: fixed; inset: 0; width: 100%; height: 100dvh; max-width: none; max-height: none;
  margin: 0; padding: 0; border: 0; background: #0c0c0c; color: #f1ede7;
  display: grid; grid-template-rows: auto 1fr auto; overflow: hidden;
}
dialog.lb:not([open]) { display: none; }
dialog.lb::backdrop { background: #0c0c0c; }
.lb-bar { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding: 0.75rem clamp(0.75rem, 2vw, 1.5rem); position: relative; z-index: 2; }
.lb-count { font: 500 0.8125rem/1 var(--font-sans); letter-spacing: 0.08em; font-variant-numeric: tabular-nums; }
.lb-actions { display: flex; gap: 0.25rem; }
.lb-btn {
  display: inline-grid; place-items: center; width: 2.75rem; height: 2.75rem; border-radius: 999px;
  color: inherit; background: transparent; border: 0; cursor: pointer; transition: background-color 160ms;
}
.lb-btn:hover { background: rgb(255 255 255 / 0.1); }
.lb-btn:focus-visible { outline: 2px solid #f1ede7; outline-offset: 2px; }
.lb-btn svg { width: 22px; height: 22px; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
.lb-stage { position: relative; overflow: hidden; touch-action: none; user-select: none; display: grid; place-items: center; min-height: 0; }
.lb-stage picture { display: contents; }
.lb-img {
  position: absolute; inset: 0; margin: auto;
  max-width: calc(100% - clamp(1rem, 10vw, 9rem)); max-height: 100%; width: auto; height: auto;
  object-fit: contain; transform-origin: center; will-change: transform; cursor: zoom-in;
  transition: opacity 220ms ease, transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
}
.lb-img.is-loading { opacity: 0; }
.lb-img.is-zoomed { cursor: grab; }
.lb-img.is-dragging { transition: none; cursor: grabbing; }
.lb-nav { position: absolute; top: 50%; translate: 0 -50%; z-index: 2; background: rgb(12 12 12 / 0.5); }
.lb-prev { left: clamp(0.25rem, 1.5vw, 1.25rem); }
.lb-next { right: clamp(0.25rem, 1.5vw, 1.25rem); }
.lb-caption { padding: 0.75rem clamp(1rem, 3vw, 2rem) 1.25rem; text-align: center; font-size: 0.875rem; line-height: 1.5; color: #c9c3bb; min-height: 3.25rem; max-width: 60rem; margin: 0 auto; }
.lb-toast {
  position: absolute; left: 50%; bottom: 4.5rem; translate: -50% 0; padding: 0.5rem 1rem; border-radius: 999px;
  background: #f1ede7; color: #111; font-size: 0.8125rem; font-weight: 500; opacity: 0; pointer-events: none; transition: opacity 200ms;
}
.lb-toast.is-visible { opacity: 1; }
@media (hover: none) { .lb-nav { display: none; } }
@media (prefers-reduced-motion: reduce) { .lb-img { transition: none; } }
`;

const icon = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${d}</svg>`;
const ICONS = {
  close: icon('<path d="M6 6l12 12M18 6 6 18"/>'),
  prev: icon('<path d="M15 5l-7 7 7 7"/>'),
  next: icon('<path d="M9 5l7 7-7 7"/>'),
  share: icon('<path d="M12 3v12M7 8l5-5 5 5M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/>'),
};

let dialog: HTMLDialogElement;
let img: HTMLImageElement;
let srcAvif: HTMLSourceElement;
let srcWebp: HTMLSourceElement;
let countEl: HTMLElement;
let captionEl: HTMLElement;
let toastEl: HTMLElement;
let stage: HTMLElement;

let items: HTMLAnchorElement[] = [];
let index = 0;
let opts: Opts = { title: '' };

// Zoom / pan / swipe state
let scale = 1, tx = 0, ty = 0;
const pointers = new Map<number, { x: number; y: number }>();
let pinchStart = 0, pinchScale = 1;
let dragStart = { x: 0, y: 0, tx: 0, ty: 0 };
let swipeDx = 0;
let lastTap = 0;
let moved = false;

function build() {
  const style = document.createElement('style');
  style.textContent = css;
  document.head.append(style);

  dialog = document.createElement('dialog');
  dialog.className = 'lb';
  dialog.setAttribute('aria-label', 'Photo viewer');
  dialog.innerHTML = `
    <div class="lb-bar">
      <p class="lb-count" aria-live="polite"></p>
      <div class="lb-actions">
        <button type="button" class="lb-btn" data-act="share" aria-label="Share this photo">${ICONS.share}</button>
        <button type="button" class="lb-btn" data-act="close" aria-label="Close photo viewer" autofocus>${ICONS.close}</button>
      </div>
    </div>
    <div class="lb-stage">
      <picture><source type="image/avif"><source type="image/webp"><img class="lb-img" alt="" decoding="async"></picture>
      <button type="button" class="lb-btn lb-nav lb-prev" data-act="prev" aria-label="Previous photo">${ICONS.prev}</button>
      <button type="button" class="lb-btn lb-nav lb-next" data-act="next" aria-label="Next photo">${ICONS.next}</button>
    </div>
    <p class="lb-caption"></p>
    <p class="lb-toast" role="status"></p>`;
  document.body.append(dialog);

  stage = dialog.querySelector('.lb-stage')!;
  img = dialog.querySelector('.lb-img')!;
  [srcAvif, srcWebp] = [...dialog.querySelectorAll('source')];
  countEl = dialog.querySelector('.lb-count')!;
  captionEl = dialog.querySelector('.lb-caption')!;
  toastEl = dialog.querySelector('.lb-toast')!;

  dialog.addEventListener('click', (e) => {
    const act = (e.target as Element).closest<HTMLElement>('[data-act]')?.dataset.act;
    if (act === 'close') close();
    else if (act === 'prev') go(index - 1);
    else if (act === 'next') go(index + 1);
    else if (act === 'share') share();
  });
  dialog.addEventListener('keydown', onKey);
  dialog.addEventListener('close', onClosed);
  img.addEventListener('load', () => img.classList.remove('is-loading'));

  stage.addEventListener('pointerdown', onDown);
  stage.addEventListener('pointermove', onMove);
  stage.addEventListener('pointerup', onUp);
  stage.addEventListener('pointercancel', onUp);
  stage.addEventListener('wheel', onWheel, { passive: false });
  img.addEventListener('dblclick', (e) => toggleZoom(e.clientX, e.clientY));
}

export function openLightbox(links: HTMLAnchorElement[], start: number, o: Opts) {
  if (!dialog) build();
  items = links;
  opts = o;
  show(start);
  if (!dialog.open) dialog.showModal();
}

function show(i: number) {
  index = (i + items.length) % items.length;
  const a = items[index];
  const thumb = a.querySelector('img');
  resetZoom(false);
  img.classList.add('is-loading');
  srcAvif.srcset = a.dataset.avif ?? '';
  srcWebp.srcset = a.dataset.webp ?? '';
  srcAvif.sizes = srcWebp.sizes = '100vw';
  img.width = Number(a.dataset.w);
  img.height = Number(a.dataset.h);
  img.src = a.href;
  img.alt = thumb?.alt ?? '';
  if (img.complete) img.classList.remove('is-loading');
  countEl.textContent = `${index + 1} / ${items.length}`;
  captionEl.textContent = a.dataset.caption || thumb?.alt || '';
  history.replaceState(null, '', `#photo-${index + 1}`);
  preload(index + 1);
  preload(index - 1);
}

function preload(i: number) {
  const a = items[(i + items.length) % items.length];
  if (!a) return;
  const p = new Image();
  p.sizes = '100vw';
  p.srcset = a.dataset.webp ?? '';
  p.src = a.href;
}

function go(i: number) {
  if (items.length > 1) show(i);
}

function close() {
  dialog.close();
}

function onClosed() {
  history.replaceState(null, '', location.pathname + location.search);
  const target = items[index] ?? opts.trigger;
  target?.focus({ preventScroll: true });
  target?.scrollIntoView({ block: 'nearest' });
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Tab') {
    // Strict focus trap: cycle through the viewer's own controls.
    const f = [...dialog.querySelectorAll<HTMLElement>('button')].filter((b) => b.offsetParent !== null);
    const i = f.indexOf(document.activeElement as HTMLElement);
    const nextI = e.shiftKey ? (i <= 0 ? f.length - 1 : i - 1) : (i === f.length - 1 ? 0 : i + 1);
    f[nextI]?.focus();
    e.preventDefault();
    return;
  }
  switch (e.key) {
    case 'ArrowRight': go(index + 1); break;
    case 'ArrowLeft': go(index - 1); break;
    case 'Home': go(0); break;
    case 'End': go(items.length - 1); break;
    case '+': case '=': setZoom(Math.min(4, scale * 1.5)); break;
    case '-': setZoom(Math.max(1, scale / 1.5)); break;
    case '0': resetZoom(true); break;
    default: return;
  }
  e.preventDefault();
}

async function share() {
  const url = `${location.origin}${location.pathname}#photo-${index + 1}`;
  const title = opts.title;
  try {
    if (navigator.share && matchMedia('(hover: none)').matches) {
      await navigator.share({ title, url });
      return;
    }
    await navigator.clipboard.writeText(url);
    toast('Link to this photo copied');
  } catch (err) {
    if ((err as DOMException)?.name !== 'AbortError') toast(url);
  }
}

let toastTimer: number | undefined;
function toast(msg: string) {
  toastEl.textContent = msg;
  toastEl.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove('is-visible'), 2200);
}

/* ---------- zoom & pan ---------- */

function apply() {
  img.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
  img.classList.toggle('is-zoomed', scale > 1);
}

function clampPan() {
  const r = img.getBoundingClientRect();
  const baseW = r.width / scale, baseH = r.height / scale;
  const maxX = Math.max(0, (baseW * scale - stage.clientWidth) / 2 + 40);
  const maxY = Math.max(0, (baseH * scale - stage.clientHeight) / 2 + 40);
  tx = Math.max(-maxX, Math.min(maxX, tx));
  ty = Math.max(-maxY, Math.min(maxY, ty));
}

function setZoom(s: number, cx?: number, cy?: number) {
  const prev = scale;
  scale = Math.max(1, Math.min(4, s));
  if (cx !== undefined && cy !== undefined) {
    // Keep the point under the finger/cursor still while zooming.
    const r = stage.getBoundingClientRect();
    const px = cx - (r.left + r.width / 2), py = cy - (r.top + r.height / 2);
    tx = px - ((px - tx) * scale) / prev;
    ty = py - ((py - ty) * scale) / prev;
  }
  if (scale === 1) { tx = 0; ty = 0; }
  clampPan();
  apply();
}

function resetZoom(animate: boolean) {
  if (!animate) img.classList.add('is-dragging');
  scale = 1; tx = 0; ty = 0;
  apply();
  if (!animate) requestAnimationFrame(() => img.classList.remove('is-dragging'));
}

function toggleZoom(x: number, y: number) {
  if (scale > 1) resetZoom(true);
  else setZoom(2.5, x, y);
}

const dist = () => {
  const [a, b] = [...pointers.values()];
  return Math.hypot(a.x - b.x, a.y - b.y);
};

function onDown(e: PointerEvent) {
  if ((e.target as Element).closest('button')) return;
  stage.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  moved = false;
  if (pointers.size === 2) {
    pinchStart = dist();
    pinchScale = scale;
  } else {
    dragStart = { x: e.clientX, y: e.clientY, tx, ty };
    swipeDx = 0;
  }
  img.classList.add('is-dragging');
}

function onMove(e: PointerEvent) {
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    setZoom((pinchScale * dist()) / pinchStart, (a.x + b.x) / 2, (a.y + b.y) / 2);
    moved = true;
    return;
  }
  const dx = e.clientX - dragStart.x, dy = e.clientY - dragStart.y;
  if (Math.abs(dx) + Math.abs(dy) > 6) moved = true;
  if (scale > 1) {
    tx = dragStart.tx + dx;
    ty = dragStart.ty + dy;
    clampPan();
  } else {
    swipeDx = dx;
    tx = dx * 0.6;
  }
  apply();
}

function onUp(e: PointerEvent) {
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);
  if (pointers.size > 0) {
    // Lifting one finger of a pinch: continue as a drag with the other.
    const [p] = [...pointers.values()];
    dragStart = { x: p.x, y: p.y, tx, ty };
    return;
  }
  img.classList.remove('is-dragging');

  if (scale === 1) {
    const threshold = Math.min(90, stage.clientWidth * 0.15);
    if (swipeDx <= -threshold) go(index + 1);
    else if (swipeDx >= threshold) go(index - 1);
    else { tx = 0; apply(); }
  }

  // Double-tap to zoom (touch). Mouse users get dblclick.
  if (!moved && e.pointerType === 'touch') {
    const now = performance.now();
    if (now - lastTap < 300) { toggleZoom(e.clientX, e.clientY); lastTap = 0; }
    else lastTap = now;
  }
}

function onWheel(e: WheelEvent) {
  // Trackpad pinch arrives as ctrl+wheel.
  if (!e.ctrlKey) return;
  e.preventDefault();
  setZoom(scale * Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY);
}
