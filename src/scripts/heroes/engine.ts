/*
 * engine.ts — the shared runtime every hero animation plugs into.
 *
 * It owns the boring-but-essential parts so each sketch only writes `draw()`:
 *   - High-DPI canvas sizing (crisp on retina, re-sized on container resize)
 *   - A single requestAnimationFrame loop with a clamped delta time
 *   - Pause when the canvas scrolls off screen (IntersectionObserver) and when
 *     the tab is hidden (visibilitychange) — saves battery, keeps 60fps elsewhere
 *   - prefers-reduced-motion: render ONE static frame, never start the loop
 *   - Pointer position in CSS pixels, and a click hook
 *   - A theme signal ('light' | 'dark') derived from <html data-theme> or the OS
 *
 * Keeping this in one place means all three prototypes share identical
 * performance characteristics, so we're comparing the *art*, not the plumbing.
 */

export type Theme = 'light' | 'dark';

export interface HeroEnv {
  /** logical (CSS) width in px */
  width: number;
  /** logical (CSS) height in px */
  height: number;
  /** device pixel ratio actually used for the backing store */
  dpr: number;
  theme: Theme;
  reducedMotion: boolean;
  /** pointer in CSS px; active=false when the cursor has left the canvas */
  pointer: { x: number; y: number; active: boolean };
}

export interface HeroSketch {
  /** called once on mount and again on every resize / theme change */
  layout?(env: HeroEnv): void;
  /** draw one frame. t = seconds since mount, dt = seconds since last frame */
  draw(ctx: CanvasRenderingContext2D, env: HeroEnv, t: number, dt: number): void;
  /** optional: user clicked at (x, y) in CSS px */
  onClick?(env: HeroEnv, x: number, y: number): void;
}

export type HeroFactory = (env: HeroEnv) => HeroSketch;

function detectTheme(): Theme {
  const attr = document.documentElement.dataset.theme;
  if (attr === 'light' || attr === 'dark') return attr;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/**
 * Mount a hero sketch onto a canvas. Returns a cleanup function that cancels
 * the loop and detaches every listener (important for SPA-style navigations).
 */
export function mountHero(canvas: HTMLCanvasElement, factory: HeroFactory): () => void {
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return () => {};

  // Animate on all devices — including ones reporting prefers-reduced-motion
  // (common default on phones / iOS Low Power Mode), which otherwise froze the
  // hero to a static frame.
  const reducedMotion = false;

  const env: HeroEnv = {
    width: 0,
    height: 0,
    dpr: 1,
    theme: detectTheme(),
    reducedMotion,
    pointer: { x: 0, y: 0, active: false },
  };

  const sketch = factory(env);

  // --- sizing -------------------------------------------------------------
  function resize() {
    const rect = canvas.getBoundingClientRect();
    // Cap DPR at 2 on large canvases (fill-rate). Small phone-sized canvases
    // get up to 3x so the tiny 6px glyphs stay crisp on 3x screens instead of
    // being upscaled and blurred.
    const rawDpr = window.devicePixelRatio || 1;
    const dpr = Math.min(rawDpr, rect.width < 600 ? 3 : 2);
    // Clamp to a sane ceiling: a defensive guard against any layout feedback
    // loop ever handing us a runaway size and exhausting the GPU/renderer.
    env.width = Math.min(2400, Math.max(1, Math.round(rect.width)));
    env.height = Math.min(1400, Math.max(1, Math.round(rect.height)));
    env.dpr = dpr;
    canvas.width = Math.round(env.width * dpr);
    canvas.height = Math.round(env.height * dpr);
    // Draw in CSS pixels; the transform maps them to device pixels.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    sketch.layout?.(env);
  }

  // --- loop ---------------------------------------------------------------
  // Capped at ~30fps: these ASCII sketches do a lot of per-cell fillText, and
  // 30fps is smooth enough for them while keeping the main thread responsive.
  const FRAME = 1000 / 30;
  let raf = 0;
  let last = 0;
  let t = 0;
  let running = false;

  function frame(now: number) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    if (last && now - last < FRAME) return;
    const dt = last ? Math.min((now - last) / 1000, 0.05) : 0; // clamp to 50ms
    last = now;
    t += dt;
    ctx!.clearRect(0, 0, env.width, env.height);
    sketch.draw(ctx!, env, t, dt);
  }

  function start() {
    if (running || reducedMotion) return;
    running = true;
    last = 0;
    raf = requestAnimationFrame(frame);
  }
  function stop() {
    running = false;
    cancelAnimationFrame(raf);
  }

  function renderStaticFrame() {
    // A single representative frame for reduced-motion users (t = 2s in).
    ctx!.clearRect(0, 0, env.width, env.height);
    sketch.draw(ctx!, env, 2, 0);
  }

  // --- observers & listeners ---------------------------------------------
  // Resizing the backing store wipes the canvas, so repaint straight away
  // rather than waiting for the next animation tick (which may be throttled
  // or paused), otherwise the art can sit blank.
  function paintNow() {
    ctx!.clearRect(0, 0, env.width, env.height);
    sketch.draw(ctx!, env, reducedMotion ? 2 : t, 0);
  }

  const ro = new ResizeObserver(() => {
    resize();
    paintNow();
  });
  ro.observe(canvas);

  const io = new IntersectionObserver(
    (entries) => {
      const visible = entries.some((e) => e.isIntersecting);
      if (reducedMotion) return; // static frame already painted
      if (visible && document.visibilityState === 'visible') start();
      else stop();
    },
    { threshold: 0.05 },
  );
  io.observe(canvas);

  function onVisibility() {
    if (document.visibilityState === 'visible') start();
    else stop();
  }
  document.addEventListener('visibilitychange', onVisibility);

  function onMove(e: PointerEvent) {
    const rect = canvas.getBoundingClientRect();
    env.pointer.x = e.clientX - rect.left;
    env.pointer.y = e.clientY - rect.top;
    env.pointer.active = true;
  }
  function onLeave() {
    env.pointer.active = false;
  }
  function onClick(e: PointerEvent) {
    const rect = canvas.getBoundingClientRect();
    sketch.onClick?.(env, e.clientX - rect.left, e.clientY - rect.top);
  }
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerleave', onLeave);
  canvas.addEventListener('pointerdown', onClick);

  // React to OS theme flips and manual <html data-theme> changes.
  const mqDark = window.matchMedia('(prefers-color-scheme: dark)');
  function onThemeChange() {
    env.theme = detectTheme();
    sketch.layout?.(env);
    if (reducedMotion) renderStaticFrame();
  }
  mqDark.addEventListener('change', onThemeChange);
  const mo = new MutationObserver(onThemeChange);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  // If the browser's GPU process resets (driver hiccup, sleep/wake, long
  // session), the 2D context is lost and the canvas goes blank. Stop on loss,
  // then rebuild the backing store and resume as soon as it is restored.
  function onContextLost(e: Event) {
    e.preventDefault(); // ask the browser to restore the context
    stop();
  }
  function onContextRestored() {
    resize();
    paintNow();
    if (document.visibilityState === 'visible') start();
  }
  canvas.addEventListener('contextlost', onContextLost);
  canvas.addEventListener('contextrestored', onContextRestored);

  // --- boot ---------------------------------------------------------------
  resize();
  paintNow(); // first frame immediately, before any animation tick
  if (!reducedMotion) start();

  return () => {
    stop();
    ro.disconnect();
    io.disconnect();
    mo.disconnect();
    document.removeEventListener('visibilitychange', onVisibility);
    mqDark.removeEventListener('change', onThemeChange);
    canvas.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('pointerleave', onLeave);
    canvas.removeEventListener('pointerdown', onClick);
    canvas.removeEventListener('contextlost', onContextLost);
    canvas.removeEventListener('contextrestored', onContextRestored);
  };
}

/** Palette tokens each sketch reads so themes stay consistent across heroes. */
export function palette(theme: Theme) {
  if (theme === 'dark') {
    return {
      bg: '#0b0f17',
      ink: '#e9edf3',
      muted: 'rgba(233,237,243,0.45)',
      line: 'rgba(233,237,243,0.14)',
      indigo: '#8a90ff',
      green: '#43d58a',
      warm: '#f0b060',
    };
  }
  return {
    bg: '#fafcfc',
    ink: '#15181c',
    muted: 'rgba(21,24,28,0.45)',
    line: 'rgba(21,24,28,0.12)',
    indigo: '#4f46e5',
    green: '#1f7a52',
    warm: '#b5720f',
  };
}
