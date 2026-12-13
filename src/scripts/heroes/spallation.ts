/*
 * spallation.ts — the main-tab hero: neutron spallation on a spherical target,
 * rendered as monospace ASCII on a canvas (after the "neutron spallation
 * analysis" project).
 *
 * A shaded spherical target sits at the centre. Roughly every two seconds a
 * single neutron is shot at the target; on impact a modest spray of residual
 * products flies out of the centre in all directions as fine ASCII tracks, in
 * neon green / yellow / blue (after the reference event display). Between shots
 * the spray fades, so the scene pulses rather than streaming continuously.
 *
 * Interaction: while the pointer is inside the art, the next neutron is fired
 * from the cursor (a faint aiming beam shows where it will come from); otherwise
 * it comes from a random edge. The neutron only ever originates over the art.
 *
 * prefers-reduced-motion paints one static frame (engine); the engine also
 * pauses off-screen / when the tab is hidden and caps the fps. Click toggles
 * pause. Intensities accumulate into per-colour buffers; each grid cell then
 * picks a glyph from a density ramp and the dominant colour.
 */

import { type HeroEnv, type HeroFactory } from './engine';

const RAMP = ' .:-=+*#%@';
// Geant4 drawByParticleID defaults: gamma green, neutron yellow, proton cyan
const GREEN = '0, 255, 0'; // gamma
const YELLOW = '255, 255, 0'; // neutron
const CYAN = '0, 255, 255'; // proton
const BLUE = '58, 180, 255';
const INK = '232, 230, 225';

const N_PARTICLES = 220; // spallation-product pool (bursts are modest now)
const NEUTRON_INTERVAL = 2.0; // seconds between neutron shots
const BURST_N = 52; // products per impact (~a quarter of the old density)
// incoming proton beam: shoots from the source to the sphere, then fades
const BEAM_GROW = 0.12; // seconds for the beam to reach the sphere
const BEAM_FADE = 0.3; // seconds the beam takes to fade after impact

type Col = 'g' | 'y' | 'c' | 'b';

interface Particle {
  active: boolean;
  ang: number;
  r: number;
  speed: number;
  life: number;
  maxLife: number;
  col: Col;
  trail: number;
}

interface Neutron {
  active: boolean;
  x: number;
  y: number;
  dx: number;
  dy: number;
  dist: number;
  speed: number;
  age: number;
  hit: boolean;
}

let seed = 91711;
function rnd() {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
}

function spallCol(): Col {
  const r = rnd();
  if (r < 0.4) return 'g';
  if (r < 0.78) return 'y';
  if (r < 0.89) return 'c';
  return 'b';
}

export const spallationHero: HeroFactory = () => {
  let cols = 0;
  let rows = 0;
  let cellPx = 5;
  let cx = 0;
  let cy = 0;
  let tR = 0;
  let maxR = 0;

  const parts: Particle[] = [];
  const neutrons: Neutron[] = [];

  let ig = new Float32Array(0);
  let iy = new Float32Array(0);
  let ib = new Float32Array(0);
  let ic = new Float32Array(0);
  let ik = new Float32Array(0);

  let paused = false;
  let neutronT = NEUTRON_INTERVAL; // fire soon after load

  function freePart(): Particle | null {
    for (const p of parts) if (!p.active) return p;
    return null;
  }

  function spawnOne(baseAng = 0, spread = Math.PI * 2) {
    const p = freePart();
    if (!p) return;
    p.active = true;
    p.ang = baseAng + (rnd() - 0.5) * spread;
    p.r = tR * (0.55 + rnd() * 0.45);
    // slower so each trajectory is legible and stays on screen for its full life
    p.speed = maxR / (2.25 + rnd() * 1.05);
    p.life = 0;
    p.maxLife = 1.95 + rnd() * 0.9; // 150% of the previous duration
    p.col = spallCol();
    p.trail = 3 + rnd() * 4;
  }

  function burst(n: number) {
    for (let i = 0; i < n; i++) spawnOne();
  }

  function fireNeutron(fromX: number, fromY: number) {
    const dxp = cx - fromX;
    const dyp = cy - fromY;
    const dd = Math.hypot(dxp, dyp) || 1;
    const nu = neutrons.find((x) => !x.active);
    if (!nu) return;
    nu.active = true;
    nu.x = fromX;
    nu.y = fromY;
    nu.dx = dxp / dd;
    nu.dy = dyp / dd;
    nu.dist = dd;
    nu.speed = 0;
    nu.age = 0;
    nu.hit = false;
  }

  function layout(e: HeroEnv) {
    cellPx = 5;
    cols = Math.max(8, Math.floor(e.width / cellPx));
    rows = Math.max(8, Math.floor(e.height / cellPx));
    cx = cols / 2;
    cy = rows / 2;
    const m = Math.min(cols, rows);
    tR = Math.max(4, m * 0.16);
    maxR = Math.hypot(cols / 2, rows / 2) * 1.02;
    ig = new Float32Array(cols * rows);
    iy = new Float32Array(cols * rows);
    ib = new Float32Array(cols * rows);
    ic = new Float32Array(cols * rows);
    ik = new Float32Array(cols * rows);
    if (parts.length === 0) {
      for (let i = 0; i < N_PARTICLES; i++) {
        parts.push({ active: false, ang: 0, r: 0, speed: 0, life: 0, maxLife: 0, col: 'g', trail: 3 });
      }
      for (let i = 0; i < 3; i++) {
        neutrons.push({ active: false, x: 0, y: 0, dx: 0, dy: 0, dist: 0, speed: 0, age: 0, hit: false });
      }
      // seed a burst so the first (and reduced-motion) frame is alive
      burst(BURST_N);
      for (const p of parts) if (p.active) p.r = tR + rnd() * maxR * 0.6;
    }
  }

  function buf(c: Col) {
    return c === 'g' ? ig : c === 'y' ? iy : c === 'c' ? ic : ib;
  }

  function dep(b: Float32Array, gx: number, gy: number, v: number) {
    const c = Math.round(gx);
    const r = Math.round(gy);
    if (c < 0 || c >= cols || r < 0 || r >= rows) return;
    b[r * cols + c] += v;
  }

  function depStreak(b: Float32Array, a: number, r0: number, r1: number, peak: number) {
    const dx = Math.cos(a);
    const dy = Math.sin(a) * 0.9;
    for (let rr = Math.max(0, r0); rr <= r1; rr += 0.8) {
      const f = (rr - r0) / Math.max(0.001, r1 - r0);
      dep(b, cx + dx * rr, cy + dy * rr, peak * (0.3 + 0.7 * f));
    }
  }

  function depLine(b: Float32Array, x0: number, y0: number, x1: number, y1: number, peak: number) {
    const d = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(1, Math.floor(d / 0.8));
    for (let s = 0; s <= steps; s++) {
      const f = s / steps;
      dep(b, x0 + (x1 - x0) * f, y0 + (y1 - y0) * f, peak * (0.35 + 0.65 * (1 - f)));
    }
  }

  function drawTarget() {
    const R = Math.ceil(tR);
    // light from the upper-left, toward the viewer (normalised)
    const ll = Math.hypot(0.42, 0.52, 0.74);
    const Lx = -0.42 / ll;
    const Ly = -0.52 / ll;
    const Lz = 0.74 / ll;
    for (let yy = -R; yy <= R; yy++) {
      for (let xx = -R; xx <= R; xx++) {
        const nx = xx / tR;
        const ny = yy / tR;
        const d2 = nx * nx + ny * ny;
        if (d2 > 1) continue;
        const nz = Math.sqrt(1 - d2);
        // lambert diffuse + a tight phong-ish highlight; the ambient floor keeps
        // the shadowed limb faintly visible so the full round silhouette reads.
        const diff = Math.max(0, nx * Lx + ny * Ly + nz * Lz);
        const spec = Math.pow(diff, 11);
        const v = 0.13 + diff * diff * 0.85 + spec * 1.1;
        dep(ik, cx + xx, cy + yy * 0.95, v);
      }
    }
  }

  return {
    layout,

    onClick() {
      paused = !paused;
    },

    draw(ctx, e, _t, dt) {
      const step = paused ? 0 : dt > 0 ? Math.min(dt, 0.05) : 1 / 60;
      ig.fill(0);
      iy.fill(0);
      ib.fill(0);
      ic.fill(0);
      ik.fill(0);

      const over = e.pointer.active;
      const pgx = over ? e.pointer.x / cellPx : -999;
      const pgy = over ? e.pointer.y / cellPx : -999;

      // --- spherical target ------------------------------------------------
      drawTarget();

      // --- one neutron shot every ~2s (from the cursor if over the art) -----
      neutronT += step;
      if (neutronT >= NEUTRON_INTERVAL) {
        neutronT = 0;
        if (over) {
          fireNeutron(pgx, pgy);
        } else {
          const a = rnd() * Math.PI * 2;
          fireNeutron(cx + Math.cos(a) * maxR * 0.95, cy + Math.sin(a) * maxR * 0.95 * 0.9);
        }
      }

      // faint aiming beam showing where the next neutron will come from
      if (over) depLine(ik, pgx, pgy, cx, cy, 0.35);

      // proton beam: a brief flash from the source to the sphere; burst on impact
      for (const nu of neutrons) {
        if (!nu.active) continue;
        nu.age += step;
        const span = Math.max(0, nu.dist - tR); // source -> sphere surface
        const reach = span * Math.min(1, nu.age / BEAM_GROW);
        if (!nu.hit && nu.age >= BEAM_GROW) {
          nu.hit = true;
          burst(BURST_N);
        }
        const fade = nu.hit ? 1 - (nu.age - BEAM_GROW) / BEAM_FADE : 1;
        if (fade <= 0) {
          nu.active = false;
          continue;
        }
        // draw head (brightest) back to the source
        depLine(ic, nu.x + nu.dx * reach, nu.y + nu.dy * reach * 0.9, nu.x, nu.y, 1.0 * fade);
      }

      // --- integrate + draw spallation products ----------------------------
      for (const p of parts) {
        if (!p.active) continue;
        p.life += step;
        p.r += p.speed * step;
        if (p.life > p.maxLife || p.r - p.trail > maxR) {
          p.active = false;
          continue;
        }
        // lingering trajectory: draw the whole path from the centre out to the
        // particle's head, head-weighted, fading over the particle's life
        const fade = 1 - p.life / p.maxLife;
        depStreak(buf(p.col), p.ang, tR * 0.7, p.r, 0.5 * fade);
      }

      // --- hot centre (subtle; the sphere carries its own highlight) -------
      dep(ik, cx, cy, 0.45);

      // --- rasterise to glyphs ---------------------------------------------
      ctx.font = `${cellPx + 1}px ui-monospace, 'SF Mono', Menlo, monospace`;
      ctx.textBaseline = 'top';
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const i = r * cols + c;
          const g = ig[i];
          const y = iy[i];
          const bl = ib[i];
          const cy_ = ic[i];
          const k = ik[i];
          const total = g + y + bl + cy_ + k;
          if (total < 0.08) continue;
          let gi = Math.floor(total * (RAMP.length - 1) * 0.9);
          if (gi <= 0) continue;
          if (gi > RAMP.length - 1) gi = RAMP.length - 1;
          // dominant colour wins the cell
          let rgb = INK;
          let max = k;
          if (g > max) {
            max = g;
            rgb = GREEN;
          }
          if (y > max) {
            max = y;
            rgb = YELLOW;
          }
          if (bl > max) {
            max = bl;
            rgb = BLUE;
          }
          if (cy_ > max) {
            max = cy_;
            rgb = CYAN;
          }
          const a = Math.min(0.95, 0.26 + total * 0.5);
          ctx.fillStyle = `rgba(${rgb}, ${a})`;
          ctx.fillText(RAMP[gi], c * cellPx, r * cellPx);
        }
      }
    },
  };
};
