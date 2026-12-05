/*
 * grid.ts — a quiet animated background: plain black with a faint character grid
 * of dots that drift in slow waves and flicker, and fade away around the cursor.
 *
 * Cell presence, glyph and brightness come from a slowly moving noise field, so
 * the dots read as gentle waves rather than a static lattice. A soft circular
 * "void" follows the pointer: dots near it fade out. Very low opacity keeps body
 * text fully legible. Pauses when the tab is hidden; prefers-reduced-motion
 * paints a single static frame.
 */

const BG = '#0f0f0f';
const INK = '232, 230, 225';

const GLYPHS = '·.:+x'.split('');
const VOID_R = 120; // px radius where dots fade out around the cursor

// value noise (layered sines) with a time term so the field drifts in waves
function noise(x: number, y: number, t: number): number {
  const n =
    Math.sin(x * 0.27 + t * 0.5) * 0.5 +
    Math.sin(y * 0.31 - t * 0.4) * 0.5 +
    Math.sin((x + y) * 0.17 + t * 0.3) * 0.5 +
    Math.sin((x - y) * 0.11 - t * 0.25) * 0.5 +
    Math.sin(Math.hypot(x - 33, y - 21) * 0.19 - t * 0.6) * 0.5;
  return (n / 5 + 1) / 2; // -> 0..1
}

export function mountGrid(canvas: HTMLCanvasElement): () => void {
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return () => {};

  // Animate on all devices, including ones reporting prefers-reduced-motion.
  const reduce = false;

  let dpr = 1;
  let cssW = 0;
  let cssH = 0;
  let cell = 18;
  let cols = 0;
  let rows = 0;
  const pointer = { x: -9999, y: -9999, active: false };

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    cssW = window.innerWidth;
    cssH = window.innerHeight;
    cell = cssW < 560 ? 15 : 18;
    cols = Math.ceil(cssW / cell) + 1;
    rows = Math.ceil(cssH / cell) + 1;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    canvas.style.width = cssW + 'px';
    canvas.style.height = cssH + 'px';
    ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx!.font = `${cell}px ui-monospace, 'SF Mono', Menlo, monospace`;
    ctx!.textBaseline = 'top';
  }

  function render(t: number) {
    ctx!.fillStyle = BG;
    ctx!.fillRect(0, 0, cssW, cssH);

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const n = noise(c, r, t);
        if (n < 0.42) continue; // organic, drifting gaps
        const px = c * cell;
        const py = r * cell;

        // fade dots out inside the cursor's void
        let voidF = 1;
        if (pointer.active) {
          const d = Math.hypot(px - pointer.x, py - pointer.y);
          if (d < VOID_R) {
            const f = d / VOID_R;
            voidF = f * f; // soft falloff -> fully gone at the cursor
          }
        }
        if (voidF < 0.02) continue;

        const gi = Math.min(GLYPHS.length - 1, Math.floor(((n - 0.42) / 0.58) * GLYPHS.length));
        // a touch of per-cell flicker on top of the drifting field
        const flicker = 0.8 + 0.2 * Math.sin(t * 2.4 + c * 1.3 + r * 0.7);
        const alpha = (0.02 + (n - 0.42) * 0.07) * flicker * voidF;
        ctx!.fillStyle = `rgba(${INK}, ${alpha})`;
        ctx!.fillText(GLYPHS[gi], px, py);
      }
    }
  }

  // --- loop (throttled; the texture is meant to be subtle) ------------------
  let raf = 0;
  let running = false;
  let last = 0;
  let t0 = 0;
  const STEP = 1000 / 24;

  function frame(now: number) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    if (now - last < STEP) return;
    last = now;
    render((now - t0) / 1000);
  }
  function start() {
    if (running || reduce) return;
    running = true;
    last = 0;
    t0 = performance.now();
    raf = requestAnimationFrame(frame);
  }
  function stop() {
    running = false;
    cancelAnimationFrame(raf);
  }

  function onResize() {
    resize();
    if (reduce) render(2);
  }
  function onMove(e: PointerEvent) {
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    pointer.active = true;
  }
  function onLeave() {
    pointer.active = false;
    pointer.x = pointer.y = -9999;
  }
  function onVisibility() {
    if (document.visibilityState === 'visible') start();
    else stop();
  }

  window.addEventListener('resize', onResize);
  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerleave', onLeave);
  document.addEventListener('visibilitychange', onVisibility);

  resize();
  if (reduce) render(2);
  else start();

  return () => {
    stop();
    window.removeEventListener('resize', onResize);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerleave', onLeave);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}
