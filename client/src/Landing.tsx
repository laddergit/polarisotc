// Landing page Polaris OTC — a single in-page view in front of the OTC app.
// Design language measured from the live https://www.contentarchitecture.dev/:
// cream #f1eee7 + near-black #232323 panels, ghost-grey #dedede hairlines,
// white #fcfcfc on dark, small orange #ff9100 accent; medium grotesque
// headlines (Inter Tight), uppercase Space Mono labels/buttons/numbers;
// 80px desktop / 16px mobile gutters; 48px two-segment buttons, radius 8px;
// 30px nav links with rolling-text hover; a hero whose black vortex panel
// zooms to full screen on scroll; a pinned escrow ledger with rolling digit
// reels; an ASCII letter field that assembles/dissolves between sections;
// a dark fee card with dashed divider; a dark FAQ with sticky heading and
// single-open Q.001 accordion; a closing vortex CTA that opens into a cream
// circle; then a cream footer. All copy is original Polaris OTC copy, English.

import {
memo,
useCallback,
useEffect,
useMemo,
useRef,
useState,
type CSSProperties,
type ReactNode,
type RefObject,
} from "react";
import logoUrl from "./assets/polaris-logo.png";
import starUrl from "./assets/polaris-star.png";
import { AsciiHandField } from "./AsciiHandField";

/* ---------- scroll helpers ---------- */

// How scrolling actually works in the hosting shell (measured from the
// built bundle's SDK CSS): the shell scrolls a fixed full-viewport root —
// [data-generated-space-root] { position: fixed; inset: 0; overflow:
// auto } — the window itself never scrolls. Two failure modes followed
// from that and froze every scroll effect at 0 on the user's device
// while a desktop probe (synthetic scrolls, events delivered instantly)
// showed them working:
//  1. an element's scroll event does not bubble, so window listeners
//     never fired for the shell's root scroller;
//  2. in the app WebView a touch fling may not deliver scroll events
//     until the gesture ends, so even a capture-phase listener sat idle
//     while the page visibly moved under the finger.
// The robust fix is to stop depending on scroll events entirely: poll
// the geometry every animation frame and publish only real changes.
// All math below is rect-based against the shell scroller's box, so it
// works identically for the shell root, the window, or any inner
// container, on desktop and mobile, from the very first pixel of a
// gesture.
let cachedScroller: HTMLElement | null = null;
function shellScroller(): HTMLElement | null {
  if (cachedScroller && cachedScroller.isConnected) return cachedScroller;
  cachedScroller = document.querySelector<HTMLElement>("[data-generated-space-root]");
  return cachedScroller;
}

// One shared frame poll for every scroll-driven effect. The expensive
// part of the old shape was not the rAF itself but what ran inside it:
// each consumer re-read layout (getBoundingClientRect / offsetHeight)
// on every frame, forever, even when nothing had moved. Now the loop
// first compares a cheap key — the scroller's scroll offsets plus the
// viewport size, all plain property reads that force no layout — and
// only runs the consumers' geometry reads when that key actually
// changed. At rest the page does zero layout reads per frame; during a
// scroll it does exactly one round per scrolled frame.
function onAnyScroll(update: () => void): () => void {
  let raf = 0;
  let stopped = false;
  let lastKey = "\u0000";
  const loop = () => {
    if (stopped) return;
    const sc = shellScroller();
    const key = sc
      ? `s${sc.scrollTop}|${sc.scrollLeft}|${sc.clientHeight}|${window.innerWidth}x${window.innerHeight}`
      : `w${window.scrollY}|${window.innerWidth}x${window.innerHeight}`;
    if (key !== lastKey) {
      lastKey = key;
      update();
    }
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
  const onResize = () => {
    lastKey = "\u0000";
    update();
  };
  window.addEventListener("resize", onResize);
  update();
  return () => {
    stopped = true;
    cancelAnimationFrame(raf);
    window.removeEventListener("resize", onResize);
  };
}

// Publish a progress value only when it actually moved, so the
// per-frame poll does not re-render consumers 60 times a second.
// `step` quantizes the published value: consumers whose visuals are
// coarse (an ASCII dissolve, a stage counter) publish in bigger steps
// and re-render a fraction as often during a scroll.
function useProgressState(step = 0.0004): readonly [number, (v: number) => void] {
  const [p, setP] = useState(0);
  const last = useRef(0);
  const publish = useCallback(
    (v: number) => {
      if (Math.abs(v - last.current) > step || ((v === 0 || v === 1) && v !== last.current)) {
        last.current = v;
        setP(v);
      }
    },
    [step],
  );
  return [p, publish] as const;
}

function useElementProgress(
  ref: RefObject<HTMLElement | null>,
  step?: number,
  smoothTau = 0,
): number {
  const [p, publish] = useProgressState(step);
  const targetRef = useRef(0);
  const dispRef = useRef(0);
  const primedRef = useRef(false);
  const chaseRef = useRef(0);
  useEffect(() => {
    // Motion smoothing (hero zoom only — other consumers pass no tau and
    // keep the raw value). Raw scroll progress arrives in discrete
    // wheel/trackpad impulses; mapped 1:1 onto panel width + letter
    // scale it makes the zoom lurch from impulse to impulse. The
    // reference's dive instead GLIDES: every measured quantity (panel
    // width, vortex centre, letter scale, copy opacity, cream radius)
    // moves a small continuous step per frame and settles just after
    // the scroll does. So the published value is an exponential chase
    // of the scroll target — frame-rate independent (dt-based), shared
    // by the DOM panel/copy/circle and the canvas via the same state,
    // so nothing can desync or jump relative to anything else. The
    // first reading (mount / restored scroll) snaps, so a restored
    // page never plays the dive on load.
    const startChase = () => {
      if (chaseRef.current) return;
      let lastT = performance.now();
      const tick = (now: number) => {
        const dt = Math.min(0.1, Math.max(0.001, (now - lastT) / 1000));
        lastT = now;
        const tgt = targetRef.current;
        const cur = dispRef.current;
        const k = 1 - Math.exp(-dt / smoothTau);
        let next = cur + (tgt - cur) * k;
        if (Math.abs(tgt - next) < 0.0006) next = tgt;
        dispRef.current = next;
        publish(next);
        if (next !== tgt) {
          chaseRef.current = requestAnimationFrame(tick);
        } else {
          chaseRef.current = 0;
        }
      };
      chaseRef.current = requestAnimationFrame(tick);
    };
    const update = () => {
      const el = ref.current;
      if (!el) return;
      const sc = shellScroller();
      const vh = sc?.clientHeight || window.innerHeight;
      const top = sc ? sc.getBoundingClientRect().top : 0;
      const total = el.offsetHeight - vh;
      const rect = el.getBoundingClientRect();
      const scrolled = Math.min(Math.max(top - rect.top, 0), Math.max(total, 1));
      const target = total > 0 ? scrolled / total : 0;
      if (!smoothTau) {
        publish(target);
        return;
      }
      targetRef.current = target;
      if (!primedRef.current) {
        primedRef.current = true;
        dispRef.current = target;
        publish(target);
        return;
      }
      if (Math.abs(target - dispRef.current) > 0.0006) startChase();
    };
    const stop = onAnyScroll(update);
    return () => {
      stop();
      if (chaseRef.current) cancelAnimationFrame(chaseRef.current);
      chaseRef.current = 0;
    };
  }, [ref, publish, smoothTau]);
  return p;
}

// Progress of an element entering the viewport: 0 when its top touches the
// viewport bottom, 1 when its top reaches ~15% from the viewport top.
// Published in coarse 0.02 steps — the dissolve edges that consume it
// resolve change far more coarsely than that.
function useEnterProgress(ref: RefObject<HTMLElement | null>): number {
  const [p, publish] = useProgressState(0.02);
  useEffect(() => {
    const update = () => {
      const el = ref.current;
      if (!el) return;
      const sc = shellScroller();
      const vh = sc?.clientHeight || window.innerHeight;
      const top = sc ? sc.getBoundingClientRect().top : 0;
      const rect = el.getBoundingClientRect();
      const raw = (vh - (rect.top - top)) / (vh * 0.85);
      publish(Math.min(1, Math.max(0, raw)));
    };
    return onAnyScroll(update);
  }, [ref, publish]);
  return p;
}

// True while the element is on (or near) the screen. Drives the
// animation pauses: CSS spins, rAF loops, and interval ticks all stop
// for elements the reader is not looking at, instead of burning the
// main thread for the whole page's lifetime.
function useOnScreen(ref: RefObject<HTMLElement | null>, rootMargin = "20% 0px"): boolean {
  const [on, setOn] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) setOn(e.isIntersecting);
      },
      { rootMargin },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [ref, rootMargin]);
  return on;
}

function usePageProgress(): number {
  const [p, publish] = useProgressState();
  useEffect(() => {
    const update = () => {
      const sc = shellScroller();
      if (sc && sc.scrollHeight > sc.clientHeight + 1) {
        publish(sc.scrollTop / (sc.scrollHeight - sc.clientHeight));
        return;
      }
      const total = document.documentElement.scrollHeight - window.innerHeight;
      publish(total > 0 ? Math.min(1, Math.max(0, window.scrollY / total)) : 0);
    };
    return onAnyScroll(update);
  }, [publish]);
  return p;
}

function useWide(): boolean {
  const [wide, setWide] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches,
  );
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const fn = () => setWide(mq.matches);
    mq.addEventListener("change", fn);
    return () => mq.removeEventListener("change", fn);
  }, []);
  return wide;
}

function useMediaMin(px: number): boolean {
  const [match, setMatch] = useState(
    () => typeof window !== "undefined" && window.matchMedia(`(min-width: ${px}px)`).matches,
  );
  useEffect(() => {
    const mq = window.matchMedia(`(min-width: ${px}px)`);
    const fn = () => setMatch(mq.matches);
    fn();
    mq.addEventListener("change", fn);
    return () => mq.removeEventListener("change", fn);
  }, [px]);
  return match;
}

function Reveal({
  children,
  className = "",
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setInView(true);
          obs.disconnect();
        }
      },
      { threshold: 0.1 },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  return (
    <div
      ref={ref}
      className={`lp-reveal ${inView ? "lp-in" : ""} ${className}`}
      style={{ animationDelay: `${delay}ms` }}
    >
      {children}
    </div>
  );
}

function scrollToId(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
}

/* ---------- rolling text (nav / button hover, like the reference) ---------- */

function RollingText({ text }: { text: string }) {
  return (
    <span className="lp-roll">
      <span className="lp-roll-inner">
        <span>{text}</span>
        <span aria-hidden="true">{text}</span>
      </span>
    </span>
  );
}

/* ---------- two-segment button (48px, radius 8px) ---------- */

function SplitButton({
  left,
  right,
  onClick,
  tone = "dark",
}: {
  left: string;
  right: string;
  onClick: () => void;
  tone?: "dark" | "light";
}) {
  const seg =
    tone === "dark"
      ? "bg-[var(--lp-panel)] text-[#fcfcfc]"
      : "bg-[#f1eee7] text-[var(--lp-ink)]";
  const divider = tone === "dark" ? "border-[#fcfcfc]/20" : "border-[#232323]/15";
  return (
    <button
      type="button"
      onClick={onClick}
      className="lp-mono flex h-12 gap-1.5 text-sm font-bold tracking-wider transition-all duration-300 hover:scale-[1.03] hover:gap-0 max-[767px]:gap-0"
    >
      {/* On touch widths the two segments sit joined as ONE button:
          the 1.5 gap only closes on hover, which phones never fire,
          so the button otherwise reads as two disjoint boxes. The
          inner corners square off below 768px to match. */}
      <span className={`flex items-center rounded-lg px-5 max-[767px]:rounded-r-none ${seg}`}>
        <RollingText text={left} />
      </span>
      <span className={`flex items-center rounded-lg px-5 max-[767px]:rounded-l-none ${seg} ${divider}`}>
        <RollingText text={right} />
        <span className="ml-2 inline-block h-2 w-2 shrink-0 rounded-full bg-[var(--lp-accent)]" />
      </span>
    </button>
  );
}

/* ---------- vortex: ONE canvas layer ---------- */

// Why a canvas, and why it replaced the SVG: the old artwork was ~18
// SVG <textPath> rings plus a dozen dashed circles, and SVG text on a
// path is the most expensive thing a browser repaints — every spin
// frame re-rasterised every glyph, and the scroll dive re-rasterised
// them again at up to 2.9x. Measured on the local headless drive that
// meant a 133ms median frame at rest and 217ms during the dive. The
// reference site stays smooth because its vortex is drawn, not laid
// out. This component does the same:
//
//  - ALL of the vortex — letter rings, dot grid, centre star — lives
//    in a single <canvas>. There is no per-frame DOM or React work:
//    scroll progress and the hold flag arrive through refs, and the
//    one rAF loop below reads them and draws.
//  - Letters are sprites: every distinct glyph is rasterised ONCE
//    into an offscreen atlas (Space Mono, white), then each frame is
//    one batched pass of drawImage calls with a per-glyph transform.
//    Geometry (which glyph sits at which angle on which ring) is
//    computed once and cached at module level — it does not depend
//    on the canvas size, so resizes never rebuild it.
//  - The dot grid stays fixed in screen space, exactly like the
//    reference: the dive zoom scales the LETTERS inside the draw
//    call; the dots only counter-rotate slowly among their bands,
//    their diameter and spacing never grow.
//  - Zoom, hold pull, and rotation are numbers inside the draw —
//    never CSS transforms on a live layer. The only layout read is
//    the wrapper's client size, synced at the top of the draw (a
//    ResizeObserver resize would land after the frame's draw and
//    clear the just-painted bitmap — see the note in the effect).
//  - The backing store is capped (DPR ≤ 1.5, lower when degraded) and
//    an adaptive quality ladder watches the frame-time EMA: sustained
//    frames over budget first thin the dot rings, then draw every
//    other letter ring, then drop the DPR to 1 — and step back up
//    when frames are cheap again. Off-screen (IntersectionObserver)
//    or when the hero reports itself inactive, the loop draws nothing.
//
// Proportions are the measured ones from the reference (see git
// history for the full table): letter rings run r 292→19 step 16 with
// size(r) = 3.3 + 0.0188·r (≈2.3:1 small-centre → large-outside),
// pitch 0.87·size, opacity 0.71→1.0 outward, coverage 0.5→1.0
// outward, golden-angle start offsets, spin periods 48s + 9s per ring
// alternating direction; the unit is anchored so the rest extent
// (≈303 units) spans ≈0.585 of the canvas height, the reference's
// measured fill. Dot rings r 298→19 step 14.5, pitch 13 units —
// sparse individual dots like the reference's, not dashed circles —
// diameter ≈0.85 units, alpha 0.34, band periods 90s + 17s
// alternating direction, behind them a static screen-space dot grid
// over the whole canvas (pitch ≈2.8% of height, alpha 0.2). The centre
// stays dark with only the small Polaris star (the white mark from the
// user's own logo file) on the black; during the dive it fades out so
// the zoomed centre is the tiny letter spiral alone.

const VORTEX_PHRASES = [
  "POLARIS OTC • ESCROW • ",
  "POINTS • WHITELIST • NFT • ",
  "FUNDS HELD IN ESCROW • ",
  "AI ADMIN VERIFIES • ",
  "POLARIS OTC • MARKETPLACE • ",
  "RELEASE BY MULTISIG • ",
];

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

type VortexGlyph = { ch: string; ang: number };
type VortexRingGeo = {
  r: number;
  size: number;
  opacity: number;
  period: number;
  dir: 1 | -1;
  glyphs: VortexGlyph[];
  introFrom: number;
  introRot: number;
  delay: number;
};
type VortexDotBand = { radii: number[]; period: number; dir: 1 | -1 };

let vortexGeoCache: { rings: VortexRingGeo[]; dotBands: VortexDotBand[] } | null = null;

function vortexGeometry(): { rings: VortexRingGeo[]; dotBands: VortexDotBand[] } {
  if (vortexGeoCache) return vortexGeoCache;
  const rings: VortexRingGeo[] = [];
  let i = 0;
  for (let r = 292; r >= 19; r -= 16) {
    const t = r / 292;
    const size = 3.3 + r * 0.0188;
    const opacity = 0.71 + 0.29 * Math.pow(t, 1.1);
    const phrase = VORTEX_PHRASES[i % VORTEX_PHRASES.length] ?? "";
    const circumference = TAU * r;
    const pitch = size * 0.87;
    const coverage = 0.5 + 0.5 * t;
    const count = Math.max(1, Math.floor((circumference * coverage) / pitch));
    const start = i * 2.39996; // golden angle: gaps never line up radially
    const glyphs: VortexGlyph[] = [];
    for (let k = 0; k < count; k += 1) {
      const ch = phrase[k % phrase.length] ?? " ";
      if (ch !== " ") glyphs.push({ ch, ang: start + (k * pitch) / r });
    }
    rings.push({
      r,
      size,
      opacity,
      period: 48 + i * 9,
      dir: i % 2 === 1 ? -1 : 1,
      glyphs,
      introFrom: i % 2 === 0 ? 1.55 : 1.38,
      introRot: (i % 2 === 0 ? 46 : -52) * DEG,
      delay: 0.2 + i * 0.07,
    });
    i += 1;
  }
  const dotRadii: number[] = [];
  for (let r = 298; r >= 19; r -= 14.5) dotRadii.push(r);
  const dotBands: VortexDotBand[] = [];
  for (let b = 0; b * 4 < dotRadii.length; b += 1) {
    dotBands.push({
      radii: dotRadii.slice(b * 4, b * 4 + 4),
      period: 90 + b * 17,
      dir: b % 2 === 1 ? -1 : 1,
    });
  }
  vortexGeoCache = { rings, dotBands };
  return vortexGeoCache;
}

/* Glyph atlas: each distinct character rasterised once; frames then
   only blit. Rebuilt once when the webfont arrives (the first build
   may fall back to a system mono).
   The cell size is TIERED (128 / 256 / 512): the draw loop states the
   largest glyph cell it is about to paint, in device pixels, and the
   atlas rebuilds at the smallest tier that covers it. A sprite is
   therefore never upscaled — the dive zoom and the closing-CTA zoom
   stay sharp at full scale instead of stretching a low-res raster
   (the blur the user photographed around the cream circle). The tier
   only ever grows within a session, so rebuilds are rare one-off
   costs, never per-frame work. Glyphs sit on an 8-column grid so a
   512 tier stays well inside canvas size limits. */
const ATLAS_TIERS = [128, 256, 512];
const ATLAS_COLS = 8;
let atlasCache: {
  canvas: HTMLCanvasElement;
  index: Map<string, number>;
  cell: number;
  cols: number;
} | null = null;
let atlasTierWanted = 128;
let atlasFontHooked = false;

function glyphAtlas(minCellPx: number): {
  canvas: HTMLCanvasElement;
  index: Map<string, number>;
  cell: number;
  cols: number;
} {
  if (!atlasFontHooked && typeof document !== "undefined" && document.fonts) {
    atlasFontHooked = true;
    document.fonts.ready
      .then(() => {
        atlasCache = null;
      })
      .catch(() => {});
  }
  const want = ATLAS_TIERS.find((t) => t >= minCellPx) ?? 512;
  if (want > atlasTierWanted) atlasTierWanted = want;
  if (atlasCache && atlasCache.cell >= atlasTierWanted) return atlasCache;
  const cell = atlasTierWanted;
  const chars: string[] = [];
  const seen = new Set<string>();
  for (const p of VORTEX_PHRASES) {
    for (const ch of p) {
      if (ch !== " " && !seen.has(ch)) {
        seen.add(ch);
        chars.push(ch);
      }
    }
  }
  const rows = Math.max(1, Math.ceil(chars.length / ATLAS_COLS));
  const c = document.createElement("canvas");
  c.width = cell * ATLAS_COLS;
  c.height = cell * rows;
  const g = c.getContext("2d");
  const index = new Map<string, number>();
  if (g) {
    g.font = `${cell * 0.72}px 'Space Mono', monospace`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = "#fcfcfc";
    chars.forEach((ch, idx) => {
      index.set(ch, idx);
      g.fillText(
        ch,
        cell * ((idx % ATLAS_COLS) + 0.5),
        cell * (Math.floor(idx / ATLAS_COLS) + 0.54),
      );
    });
  }
  atlasCache = { canvas: c, index, cell, cols: ATLAS_COLS };
  return atlasCache;
}

/* The vortex itself. In the hero it receives the scroll progress and
   the hold flag as refs and integrates the dive + hold pull in its own
   loop; standalone (closing CTA) it just spins. Either way it renders
   nothing while off-screen. */
function VortexCanvas({
  progressRef,
  holdRef,
  activeRef,
  assemble = false,
  dprCap = 1.5,
}: {
  progressRef?: RefObject<number>;
  holdRef?: RefObject<boolean>;
  activeRef?: RefObject<boolean>;
  assemble?: boolean;
  dprCap?: number;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const geo = vortexGeometry();
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let W = 2;
    let H = 2;
    let dpr = 1;
    let quality = 0; // 0 full · 1 thin dots · 2 half letter rings · 3 + dpr 1
    let ema = 16;
    let hot = 0;
    let cool = 0;
    let visible = true;
    let last = performance.now();
    const t0 = last;
    let holdAmt = 0;
    let holdRot = 0;
    let raf = 0;

    const star = new Image();
    star.src = starUrl;

    // One tiny dot sprite, blitted axis-aligned for every dot: the
    // cheapest raster path there is (no path tessellation, no rotated
    // resample). The bands' slow counter-rotation lives in the dot
    // positions, which are recomputed from the cached radii each frame.
    let dotSprite: HTMLCanvasElement | null = null;
    const getDotSprite = () => {
      if (dotSprite) return dotSprite;
      const c = document.createElement("canvas");
      c.width = 32;
      c.height = 32;
      const g = c.getContext("2d");
      if (g) {
        g.fillStyle = "#fcfcfc";
        g.beginPath();
        g.arc(16, 16, 15, 0, TAU);
        g.fill();
      }
      dotSprite = c;
      return c;
    };

    // Canvas size is synced INSIDE the draw loop (top of draw, before
    // any painting), never from a ResizeObserver. An RO callback runs
    // AFTER the frame's rAF callbacks in the same frame cycle, so an
    // RO-driven canvas.width assignment cleared the bitmap the draw
    // had just painted — on every frame while the hero panel was
    // widening, i.e. the vortex vanished for the whole duration of
    // the zoom motion and only reappeared once the width settled
    // (caught in captured mid-scroll frames: full-width black panel,
    // zero letters). Syncing at draw start makes the resize and the
    // repaint atomic within the same frame.
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) visible = e.isIntersecting;
      },
      { rootMargin: "10% 0px" },
    );
    io.observe(wrap);

    const draw = (now: number) => {
      const dtMs = now - last;
      last = now;
      // Size sync (see the note above): if the wrapper's box or the
      // wanted DPR changed, resize the backing store HERE, before
      // painting, so this same frame's draw lands on the new bitmap.
      const cw = wrap.clientWidth;
      const ch = wrap.clientHeight;
      const wantDpr = Math.min(
        window.devicePixelRatio || 1,
        quality >= 3 ? 1 : dprCap,
      );
      if (cw > 0 && ch > 0 && (cw !== W || ch !== H || wantDpr !== dpr)) {
        W = cw;
        H = ch;
        dpr = wantDpr;
        canvas.width = Math.round(W * dpr);
        canvas.height = Math.round(H * dpr);
      }
      // Adaptive quality: an EMA of real frame times steps the ladder
      // down when frames stay over budget and back up when they are
      // cheap, with dwell counters so it never flaps.
      if (dtMs > 0 && dtMs < 250) {
        ema = ema * 0.92 + dtMs * 0.08;
        if (ema > 21 && quality < 3) {
          hot += 1;
          cool = 0;
          if (hot > 45) {
            quality += 1;
            hot = 0;
          }
        } else if (ema < 12.5 && quality > 0) {
          cool += 1;
          hot = 0;
          if (cool > 240) {
            quality -= 1;
            cool = 0;
          }
        } else {
          hot = 0;
          cool = 0;
        }
      }

      const p = progressRef ? progressRef.current : 0;
      const held = holdRef ? holdRef.current : false;
      const dt = Math.min(0.05, dtMs / 1000);
      holdAmt += ((held ? 1 : 0) - holdAmt) * Math.min(1, dt * 5);
      if (holdAmt < 0.001 && !held) holdAmt = 0;
      holdRot += holdAmt * 55 * dt;

      const size = Math.min(W, H);
      // Rest fit + full-dive fill. The full extent of the artwork —
      // outer dot ring plus the letter tops above the outer letter
      // ring — spans ≈303 units of the geometry. The unit is anchored
      // to the canvas HEIGHT (with a width guard for narrow screens):
      // measured against the reference's own frames, its rest spiral
      // spans ≈0.585 of the panel height in radius — the spiral FILLS
      // the panel and bleeds past its edges, clipped by the panel
      // itself (video frame f-01). The previous anchor (short side /
      // 700, extent ≈0.43 of the short side) left the spiral a small
      // contained donut with black margins all round — the "ko jadi
      // kecil" state. The dive is the opposite state, and the reference is unambiguous there:
      // at full zoom the vortex fills the viewport edge-to-edge,
      // outer letters big at the screen edges and bleeding past
      // them, centre mid-screen — not a small contained circle with
      // black margins (the "ko jadi kecil" regression, where the old
      // fit cap held the zoom to ≈1.13×). So the zoom now runs to
      // fillScale: the factor that puts the outer extent at ≈62% of
      // the canvas's LONG side. The canvas covers the whole panel
      // (see Hero / ClosingCta), so at full dive "canvas" IS the
      // viewport and the spiral covers it on both axes. Glyph and
      // ring culls below skip whatever the zoom pushes off-canvas,
      // so the fill costs no off-screen raster work.
      const unit = Math.min(H / 518, W / 430);
      // Letter scale — the reference's measured dive curve (pin
      // progress p): 1.40× when the panel finishes widening
      // (p = 0.308), 1.60× at p = 0.385, 2.07× at p = 0.538, still
      // growing afterwards. Those points fit scale = 1 + 3.18·p^1.76
      // (accelerating growth, no plateau before the cream circle
      // covers the screen) — the hero (the usage with a holdRef)
      // follows it exactly. The closing CTA keeps the older
      // fill-the-box curve: it is a different, shorter pin and the
      // measured hero curve does not describe it.
      const growth = Math.pow(p, 1.76);
      const fillScale = progressRef
        ? Math.min(3.5, (Math.max(W, H) * 0.62) / (303 * unit))
        : 1;
      const zoom = progressRef ? easeIO(phase(p, 0.06, 0.9)) : 0;
      const heroScale = 1 + 3.18 * growth;
      // Ceiling for the intro-assemble clamp + the glyph atlas tier:
      // the hero curve's end value (4.18×) with headroom, constant so
      // the atlas tier is chosen once for the deepest zoom.
      const maxScale = holdRef ? 4.18 * 1.12 : Math.max(fillScale, 1.55);
      const scale = Math.min(
        (holdRef ? heroScale : 1 + zoom * (fillScale - 1)) * (1 + holdAmt * 0.09),
        maxScale * 1.15,
      );
      // Rotation follows the SAME growth curve as the letter scale
      // (it used to run linear in p, so mid-dive the rings spun at a
      // visibly different rate than they grew — two clocks on one
      // motion).
      const diveRot =
        (progressRef ? (holdRef ? growth : zoom) * 14 : 0) * DEG + holdRot * DEG;
      const starO = progressRef ? 1 - phase(p, 0.04, 0.3) : 1;
      const t = reduced ? 0 : now / 1000;
      const intro = assemble && !reduced ? (now - t0) / 1000 : 99;
      const cx = W / 2;
      const cy = H / 2;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);

      // Dots — screen space: no dive zoom, no dive rotation; the bands
      // only counter-rotate slowly among themselves, expressed purely
      // in the dot positions. One axis-aligned sprite blit per dot.
      const dotStep = quality >= 1 ? 2 : 1;
      const dotD = Math.max(0.6, 0.85 * unit);
      const dotHalf = dotD / 2;
      const dotImg = getDotSprite();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // Background dot grid — static in screen space across the WHOLE
      // canvas, exactly as in the reference: its panel is never bare
      // black, a faint regular lattice (pitch ≈2.8% of canvas height,
      // measured ≈27px at the reference's 958px viewport) sits behind
      // the spiral at rest, mid-dive and full-screen alike, and the
      // dive never scales or moves it. One axis-aligned blit per dot.
      const gridPitch = Math.max(16, H * 0.028) * dotStep;
      ctx.globalAlpha = 0.2;
      for (let gy = gridPitch / 2; gy < H; gy += gridPitch) {
        for (let gx = gridPitch / 2; gx < W; gx += gridPitch) {
          ctx.drawImage(dotImg, gx - dotHalf, gy - dotHalf, dotD, dotD);
        }
      }
      ctx.globalAlpha = 0.34;
      for (const band of geo.dotBands) {
        const bang = band.dir * TAU * (t / band.period);
        for (let ri = 0; ri < band.radii.length; ri += dotStep) {
          const rr = band.radii[ri] ?? 0;
          const rPx = rr * unit;
          const n = Math.max(1, Math.floor((TAU * rr) / 13));
          for (let k = 0; k < n; k += 1) {
            const a = bang + (k * 13) / rr;
            const x = cx + rPx * Math.cos(a);
            const y = cy + rPx * Math.sin(a);
            ctx.drawImage(dotImg, x - dotHalf, y - dotHalf, dotD, dotD);
          }
        }
      }

      // Letters — one pass of atlas blits. Each glyph's transform is
      // set directly (no save/restore), glyph tops pointing outward,
      // reading direction clockwise, as the SVG textPath laid them out.
      // The atlas is asked for the largest cell this frame can paint
      // (outermost ring ≈8.79 units at the deepest scale, in device
      // pixels) so its raster tier always covers the zoom — sprites
      // are downscaled, never upscaled, at every dive depth.
      const atlas = glyphAtlas(
        Math.ceil(((8.79 * unit * maxScale * 1.15) / 0.72) * dpr),
      );
      const ringStep = quality >= 2 ? 2 : 1;
      for (let i = 0; i < geo.rings.length; i += ringStep) {
        const ring = geo.rings[i];
        if (!ring) continue;
        let sc = scale;
        let alpha = ring.opacity;
        let a0 = ring.dir * TAU * (t / ring.period) + diveRot;
        if (intro < 3) {
          const e = easeIO(clamp01((intro - ring.delay) / 1.25));
          if (e <= 0) continue;
          sc *= 1 + (ring.introFrom - 1) * (1 - e);
          if (sc > maxScale) sc = maxScale; // assemble never clips either
          a0 += ring.introRot * (1 - e);
          alpha *= e;
        }
        const rPx = ring.r * unit * sc;
        const cell = (ring.size * unit * sc) / 0.72;
        const half = cell / 2;
        // Ring-level cull: during the dive the outer rings swell past
        // the canvas entirely — skip a ring whose nearest point is
        // beyond the farthest canvas corner.
        if (rPx - half > Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy))) continue;
        ctx.globalAlpha = alpha;
        for (const gl of ring.glyphs) {
          const idx = atlas.index.get(gl.ch);
          if (idx === undefined) continue;
          const a = a0 + gl.ang;
          const x = cx + rPx * Math.cos(a);
          const y = cy + rPx * Math.sin(a);
          if (x < -cell || x > W + cell || y < -cell || y > H + cell) continue;
          const oa = a + Math.PI / 2;
          const oc = Math.cos(oa);
          const os = Math.sin(oa);
          ctx.setTransform(dpr * oc, dpr * os, dpr * -os, dpr * oc, dpr * x, dpr * y);
          ctx.drawImage(
            atlas.canvas,
            (idx % atlas.cols) * atlas.cell,
            Math.floor(idx / atlas.cols) * atlas.cell,
            atlas.cell,
            atlas.cell,
            -half,
            -half,
            cell,
            cell,
          );
        }
      }

      // Centre star — small, straight on the black; scales with the
      // letter layer and fades out as the dive zooms in.
      if (starO > 0.01 && star.complete && star.naturalWidth > 0) {
        let sAlpha = starO;
        let sScale = scale;
        if (intro < 3) {
          const e = easeIO(clamp01((intro - 0.95) / 0.9));
          sAlpha *= e;
          sScale *= 0.3 + 0.7 * e;
        }
        const s = size * 0.045 * sScale;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.globalAlpha = sAlpha;
        ctx.drawImage(star, cx - s / 2, cy - s / 2, s, s);
      }
      ctx.globalAlpha = 1;
    };

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (!visible || (activeRef && !activeRef.current)) {
        last = now;
        return;
      }
      draw(now);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
    };
  }, [progressRef, holdRef, activeRef, assemble, dprCap]);

  return (
    <div ref={wrapRef} className="relative h-full w-full" aria-hidden="true">
      <canvas ref={canvasRef} className="block h-full w-full" />
    </div>
  );
}

/* ---------- nav ---------- */

const TICKER_ITEMS = [
  "PAYMENTS IN ETH / SOL ONLY",
  "FUNDS HELD IN A MULTISIG ESCROW WALLET",
  "AI ADMIN VERIFIES EVERY DEAL",
  "RELEASE & REFUND ONLY BY MULTISIG APPROVAL",
  "POINTS AIRDROP • WHITELIST • NFT",
];

const NAV_LINKS: Array<[string, string, boolean]> = [
  ["features", "Features", false],
  ["escrow", "Escrow", false],
  ["repo", "Record", false],
  ["about", "Showcase", false],
  ["fees", "Fee", true],
  ["faq", "FAQ", false],
];

function LandingNav({ onOpenApp }: { onOpenApp: () => void }) {
  const [menuOpen, setMenuOpen] = useState(false);
  // Entrance load bar inside the pill, like the reference: a white bar
  // fills under the links on first paint, then fades away.
  const [loadPhase, setLoadPhase] = useState(0);
  useEffect(() => {
    const t1 = setTimeout(() => setLoadPhase(1), 80);
    const t2 = setTimeout(() => setLoadPhase(2), 1250);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, []);
  const ticker = [...TICKER_ITEMS, ...TICKER_ITEMS];
  const go = (id: string) => {
    setMenuOpen(false);
    scrollToId(id);
  };
  return (
    <div className="lp-nav-in fixed inset-x-0 top-2 z-40 flex justify-center px-2 min-[560px]:top-3 min-[560px]:px-3">
      <div className="w-full max-w-[520px] rounded-[16px] border border-dotted border-[#7a776a] bg-[var(--lp-panel)] p-[3px]">
        <div className="overflow-hidden rounded-[13px] bg-[var(--lp-panel)] text-[#fcfcfc] shadow-[0_18px_50px_rgba(35,35,35,0.35)]">
          <div className="flex items-center gap-2 px-3 py-1.5">
            <img
              src={logoUrl}
              alt="Polaris OTC logo"
              className="h-7 w-7 shrink-0 rounded-full bg-[#fcfcfc]"
            />
            <nav aria-label="Landing navigation" className="hidden items-center min-[560px]:flex">
              {NAV_LINKS.map(([id, label, dot]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => go(id)}
                  className="lp-mono relative flex h-[30px] items-center whitespace-nowrap rounded px-[7px] text-[11px] tracking-wider text-[#c9c6ba] transition-all duration-300 hover:bg-white/10 hover:text-white"
                >
                  <RollingText text={label.toUpperCase()} />
                  {dot && (
                    <span className="absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-[var(--lp-accent)]" />
                  )}
                </button>
              ))}
            </nav>
            <button
              type="button"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((v) => !v)}
              className="lp-mono ml-auto flex h-[30px] items-center rounded-full border border-white/25 px-4 text-xs font-bold tracking-wider text-[#fcfcfc] transition-colors duration-300 hover:bg-white/10 min-[560px]:hidden"
            >
              {menuOpen ? "CLOSE" : "MENU"}
            </button>
            <button
              type="button"
              onClick={onOpenApp}
              className="lp-mono shrink-0 rounded-lg bg-[#f1eee7] px-2.5 py-2 text-[10px] font-bold tracking-wider text-[var(--lp-panel)] transition-transform duration-300 hover:scale-[1.03] min-[560px]:ml-auto"
            >
              <RollingText text="OPEN APP" />
            </button>
          </div>
          <div aria-hidden="true" className="h-[3px] w-full bg-white/10">
            <div
              className="h-full bg-[#fcfcfc] transition-[width,opacity] duration-1000 ease-out"
              style={{
                width: loadPhase >= 1 ? "100%" : "0%",
                opacity: loadPhase >= 2 ? 0 : 1,
              }}
            />
          </div>
          {menuOpen && (
            <nav aria-label="Landing menu" className="border-t border-dashed border-white/15 px-3 py-2 min-[560px]:hidden">
              {NAV_LINKS.map(([id, label, dot]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => go(id)}
                  className="lp-mono flex h-10 w-full items-center justify-between text-left text-xs font-bold uppercase tracking-wider text-[#fcfcfc]"
                >
                  <span>{label}</span>
                  {dot && <span className="h-1.5 w-1.5 rounded-full bg-[var(--lp-accent)]" />}
                </button>
              ))}
            </nav>
          )}
          <div className="overflow-hidden bg-[#f1eee7] py-0.5" aria-hidden="true">
            <div className="lp-marquee-track flex w-max items-center gap-6 whitespace-nowrap">
              {[0, 1].map((half) => (
                <span key={half} className="flex items-center gap-6">
                  {ticker.map((item, i) => (
                    <span key={`${half}-${i}`} className="lp-mono text-[10px] tracking-widest text-[#232323]">
                      {item}
                      <span className="ml-6 inline-block h-1.5 w-1.5 rounded-full bg-[var(--lp-accent)] align-middle" />
                    </span>
                  ))}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------- page minimap (top-right, like the reference) ---------- */

const MAP_SECTIONS: Array<{ id: string; label: string; w: number }> = [
  { id: "hero", label: "Hero", w: 30 },
  { id: "escrow", label: "Escrow ledger", w: 38 },
  { id: "features", label: "Safeguards", w: 24 },
  { id: "repo", label: "Deal record", w: 34 },
  { id: "how", label: "How it works", w: 28 },
  { id: "fees", label: "Platform fee", w: 32 },
  { id: "about", label: "Showcase", w: 26 },
  { id: "token", label: "Token", w: 20 },
  { id: "faq", label: "FAQ", w: 36 },
  { id: "closing", label: "Get started", w: 30 },
  { id: "footer", label: "Footer", w: 22 },
];

function Minimap() {
  const [active, setActive] = useState(0);
  const activeRef = useRef(0);
  useEffect(() => {
    // Section elements are looked up once, not on every update.
    const els = MAP_SECTIONS.map((s) => document.getElementById(s.id));
    const update = () => {
      const mid = window.innerHeight * 0.4;
      let idx = 0;
      els.forEach((el, i) => {
        if (el && el.getBoundingClientRect().top <= mid) idx = i;
      });
      if (idx !== activeRef.current) {
        activeRef.current = idx;
        setActive(idx);
      }
    };
    return onAnyScroll(update);
  }, []);
  return (
    <div className="fixed right-3 top-3 z-40 hidden lg:block">
      <div className="rounded-md border border-dotted border-[#7a776a] bg-[var(--lp-panel)]/95 p-2 shadow-[0_10px_30px_rgba(35,35,35,0.3)]">
        <p className="lp-mono mb-1.5 text-center text-[8px] uppercase tracking-[0.24em] text-[#a3a091]">
          Map
        </p>
        <div className="flex flex-col items-start gap-[3px]">
          {MAP_SECTIONS.map((s, i) => (
            <button
              key={s.id}
              type="button"
              aria-label={`Go to section: ${s.label}`}
              aria-current={i === active ? "true" : undefined}
              onClick={() => scrollToId(s.id)}
              className="group flex min-h-0 items-center gap-1.5 py-[1px]"
            >
              <span
                className={`block h-[3px] rounded-sm transition-colors duration-300 ${
                  i === active
                    ? "bg-[var(--lp-accent)]"
                    : "bg-[#fcfcfc]/35 group-hover:bg-[#fcfcfc]/75"
                }`}
                style={{ width: s.w }}
              />
              {i === active && (
                <span aria-hidden="true" className="block h-[6px] w-[6px] shrink-0 border border-[#fcfcfc]" />
              )}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ---------- cursor label chip (the reference's cursor tooltip) ------- */

// The reference's custom-cursor tooltip, as the user's video of it
// shows: a small white mono label trailing the pointer at its
// lower-right while the pointer is over the black vortex panel, with
// the hand cursor the panel itself carries.
//
// Label sequence (the whole point of the effect):
//   hover            -> CLICK & HOLD
//   button goes down -> KEEP HOLDING
//   hold pull maxes  -> RELEASE
//   button released  -> CLICK & HOLD again
// The hold pull is the canvas's own holdAmt curve — an exponential
// approach at ~5/s integrated inside VortexCanvas — so the chip
// mirrors that same curve from its own press timestamp and flips to
// RELEASE when the curve passes 0.98, the moment the pull is
// effectively at maximum. Leaving the panel mid-press cancels the
// hold, exactly like the Hero's own onPointerLeave -> holdRef false.
//
// Motion: the chip does NOT sit rigidly on the pointer. Its position
// chases the pointer with an exponential lag (tau ~0.085s): flick the
// mouse and the chip visibly trails behind, then settles back onto
// the +20/+20 lower-right offset once the pointer rests. A rAF loop
// runs while the pointer is present on the page; every frame it
// re-tests the zone — so a scroll that grows or moves the panel under
// a stationary pointer still shows/hides the chip correctly — and
// writes the transform.
//
// Zone: deliberately just the vortex panel's live rect, read fresh
// from getBoundingClientRect — no progress gate, no phase boundary,
// no other zone that could hide the chip while the hero sits idle.
// If the pointer is over the visible black panel (the right half at
// rest, the whole viewport once the scroll zoom fills the screen,
// the full-screen sticky panel in the mobile layout), the chip
// shows; anywhere else it does not. The one extra zone, the ASCII
// glyph lower on the page, keeps its own rect hit-test and label.
//
// The implementation is deliberately NOT React: a standalone DOM node
// created once, appended straight to document.body, styled entirely
// inline, driven by window-level capture listeners — nothing in the
// app tree can clip it, transform it, restyle it, or delay it behind
// a re-render.

function CursorChip() {
  useEffect(() => {
    const el = document.createElement("div");
    el.setAttribute("data-cursor-chip", "true");
    el.setAttribute("aria-hidden", "true");
    el.style.cssText = [
      "position:fixed",
      "left:0",
      "top:0",
      "z-index:2147483647",
      "pointer-events:none",
      "display:flex",
      "align-items:center",
      "height:22px",
      "padding:0 8px",
      "white-space:nowrap",
      "border-radius:2px",
      "background-color:#ffffff",
      "color:#232323",
      "font-family:'Space Mono',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace",
      "font-size:13px",
      "font-weight:700",
      "text-transform:uppercase",
      "letter-spacing:0.08em",
      "line-height:1",
      "opacity:0",
      "transform:translate3d(-200px,-200px,0)",
      "will-change:transform",
    ].join(";");
    document.body.appendChild(el);

    let px = -100;
    let py = -100;
    // The chip's own lagged position; it chases (px, py) in tick().
    let cx = -100;
    let cy = -100;
    let hasPointer = false;
    let isDown = false;
    // True only while a press that STARTED inside the vortex zone is
    // still held inside it — the same condition under which the Hero
    // keeps its holdRef set.
    let downInZone = false;
    let holdStart = 0;
    let wasVisible = false;
    let shownText = "\u0000";
    let shownBg = "";
    // Element handles are re-queried only when missing or disconnected;
    // their RECTS are read fresh in zone() on every frame.
    let panelEl: HTMLElement | null = null;
    let glyphEl: HTMLElement | null = null;
    const panel = () => {
      if (!panelEl || !panelEl.isConnected) {
        panelEl = document.querySelector<HTMLElement>("[data-hero-panel]");
      }
      return panelEl;
    };
    const glyph = () => {
      if (!glyphEl || !glyphEl.isConnected) {
        glyphEl = document.querySelector<HTMLElement>("[data-cursor-glyph]");
      }
      return glyphEl;
    };

    const inRect = (r: DOMRect) =>
      r.width > 0 &&
      r.height > 0 &&
      px >= r.left &&
      px <= r.right &&
      py >= r.top &&
      py <= r.bottom;

    const zone = (): "vortex" | "glyph" | null => {
      if (!hasPointer) return null;
      const p = panel();
      if (p && inRect(p.getBoundingClientRect())) return "vortex";
      const g = glyph();
      if (g && inRect(g.getBoundingClientRect())) return "glyph";
      return null;
    };

    const paint = () => {
      const z = zone();
      // Drifting out of the panel mid-press cancels the hold, like the
      // Hero's onPointerLeave: a re-entry without a fresh press is a
      // plain hover again.
      if (isDown && downInZone && z !== "vortex") downInZone = false;
      let text = "";
      let bg = "#ffffff";
      if (z === "vortex") {
        if (isDown && downInZone) {
          const t = (performance.now() - holdStart) / 1000;
          const prog = 1 - Math.exp(-t * 5);
          text = prog >= 0.98 ? "Release" : "Keep Holding";
        } else {
          text = "Click & Hold";
        }
      } else if (z === "glyph") {
        const g = glyph();
        if (g) {
          const base = g.dataset.cursor ?? "";
          const hold = g.dataset.cursorHold ?? "";
          text = isDown && hold ? hold : base;
          bg = g.dataset.cursorTone === "grey" ? "#dedede" : "#ffffff";
        }
      }
      if (text !== shownText) {
        shownText = text;
        el.textContent = text;
      }
      if (bg !== shownBg) {
        shownBg = bg;
        el.style.backgroundColor = bg;
      }
      if (!text) {
        wasVisible = false;
        el.style.opacity = "0";
        return;
      }
      // Appearing: start on the pointer itself, not flying in from
      // wherever the chip last rested.
      if (!wasVisible) {
        wasVisible = true;
        cx = px;
        cy = py;
      }
      el.style.transform = `translate3d(${cx + 20}px, ${cy + 20}px, 0)`;
      el.style.opacity = "1";
    };

    // The follow loop: exponential chase of the pointer (the visible
    // trailing lag), one zone re-test + paint per frame. It runs while
    // the pointer is present on the page — the same cost profile as
    // the page's existing perpetual frame polls — and stops the moment
    // the pointer leaves, so an idle page pays nothing for the chip.
    let raf = 0;
    let lastT = 0;
    const tick = (now: number) => {
      raf = 0;
      if (!hasPointer) {
        paint();
        return;
      }
      const dt = Math.min(
        0.05,
        Math.max(0.001, lastT ? (now - lastT) / 1000 : 0.016),
      );
      lastT = now;
      const k = 1 - Math.exp(-dt / 0.085);
      cx += (px - cx) * k;
      cy += (py - cy) * k;
      if (Math.abs(px - cx) < 0.1) cx = px;
      if (Math.abs(py - cy) < 0.1) cy = py;
      paint();
      raf = requestAnimationFrame(tick);
    };
    const kick = () => {
      if (!raf) {
        lastT = 0;
        raf = requestAnimationFrame(tick);
      }
    };

    const onMouseMove = (e: MouseEvent) => {
      px = e.clientX;
      py = e.clientY;
      hasPointer = true;
      kick();
    };
    const onMouseDown = (e: MouseEvent) => {
      px = e.clientX;
      py = e.clientY;
      hasPointer = true;
      if (!isDown) {
        isDown = true;
        downInZone = zone() === "vortex";
        if (downInZone) holdStart = performance.now();
      }
      kick();
    };
    const onMouseUp = () => {
      isDown = false;
      downInZone = false;
      kick();
    };
    const onLeave = () => {
      hasPointer = false;
      isDown = false;
      downInZone = false;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      paint();
    };
    window.addEventListener("mousemove", onMouseMove, { capture: true, passive: true });
    window.addEventListener("mousedown", onMouseDown, { capture: true });
    window.addEventListener("mouseup", onMouseUp, { capture: true });
    document.addEventListener("mouseleave", onLeave);
    window.addEventListener("blur", onLeave);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("mousemove", onMouseMove, { capture: true });
      window.removeEventListener("mousedown", onMouseDown, { capture: true });
      window.removeEventListener("mouseup", onMouseUp, { capture: true });
      document.removeEventListener("mouseleave", onLeave);
      window.removeEventListener("blur", onLeave);
      el.remove();
    };
  }, []);
  return null;
}

/* ---------- hero with scroll zoom ---------- */

// Scroll-zoom phase helpers: map overall hero progress p (0..1 across the
// pinned track) onto one phase window, clamped and eased.
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const phase = (v: number, a: number, b: number) => clamp01((v - a) / (b - a));
const easeIO = (t: number) =>
  t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

function Hero({ onOpenApp }: { onOpenApp: () => void }) {
  const deskRef = useRef<HTMLDivElement>(null);
  const mobRef = useRef<HTMLDivElement>(null);
  const pDesk = useElementProgress(deskRef, undefined, 0.12);
  const pMob = useElementProgress(mobRef, undefined, 0.12);
  const wide = useWide();
  const p = wide ? pDesk : pMob;
  // While the hero track is off-screen the vortex is invisible, so the
  // canvas pauses itself (heroOnRef + its own IntersectionObserver)
  // instead of drawing frames nobody sees.
  const deskOn = useOnScreen(deskRef);
  const mobOn = useOnScreen(mobRef);
  const heroOn = wide ? deskOn : mobOn;
  const heroOnRef = useRef(true);
  heroOnRef.current = heroOn;

  // Click & hold on the vortex is its own effect, separate from the
  // scroll zoom (as in the reference): while held, an inward pull and
  // an extra rotation build up smoothly; on release they ease back to
  // zero. The integration lives inside the canvas draw loop now — the
  // hero only publishes the progress and the hold flag through refs,
  // so scrolling never re-renders the artwork and the artwork never
  // writes DOM transforms.
  const pRef = useRef(0);
  pRef.current = p;
  const holdRef = useRef(false);

  // The dive's choreography, from the reference's measured motion
  // curve (pin progress p; pin length ≈1.95 viewport heights — the
  // tracks below are 295vh, i.e. 1.95vh of pinned scroll):
  //  - Panel: 50% → 100% wide, COMPLETE at p = 0.308, slow at first
  //    then accelerating (ease-in square). The vortex centre rides
  //    the panel centre from 74.5% to 50% of the viewport width over
  //    the same window — that falls out of the canvas being centred
  //    in the right-anchored panel, no separate motion.
  //  - Copy: fades FAST — opacity 0.85 at p = 0.077, 0.34 at
  //    p = 0.154; a squared phase over 0 → 0.19 fits both points.
  //  - Letters: grow the whole pin on 1 + 3.18·p^1.76 (in the canvas).
  //  - Cream circle: starts at p ≈ 0.462, radius accelerating
  //    (ease-in, pow 1.6), covering the screen as p → 1. Its full
  //    diameter is 130vmax — just past the corner-covering size for
  //    common aspect ratios, so coverage completes at the very end
  //    of the pin instead of sitting finished for the last stretch.
  const dive = Math.pow(phase(p, 0.462, 1), 1.6);
  const circleVmax = dive * 130;
  const growT = phase(p, 0, 0.308);
  const grow = growT * growT;
  const copyT = phase(p, 0, 0.19);
  const copyFade = copyT * copyT;
  // (The centre star's fade during the dive is computed inside the
  // canvas from the same progress ref.)

  const holdHandlers = {
    onPointerDown: () => {
      holdRef.current = true;
    },
    onPointerUp: () => {
      holdRef.current = false;
    },
    onPointerLeave: () => {
      holdRef.current = false;
    },
    onPointerCancel: () => {
      holdRef.current = false;
    },
  };

  const copy = (
    <>
      <p
        className="lp-mono lp-hero-in text-xs uppercase tracking-[0.14em] text-[var(--lp-dim)]"
        style={{ animationDelay: "0.05s" }}
      >
        OTC Marketplace — Points · Whitelist · NFT
      </p>
      <h1
        className="lp-h lp-hero-in mt-5 text-[38px] leading-[1.06] min-[400px]:text-[42px] min-[400px]:leading-[1.05] sm:text-[44px] lg:text-[48px] lg:leading-[1.04] xl:text-[54px]"
        style={{ animationDelay: "0.18s" }}
      >
        The OTC market where nobody sends first.
      </h1>
      <p
        className="lp-hero-in mt-6 max-w-md text-base leading-relaxed text-[var(--lp-dim)] sm:text-lg sm:leading-[23px]"
        style={{ animationDelay: "0.32s" }}
      >
        Polaris OTC matches sellers and buyers of airdrop points, whitelist
        spots, and NFTs inside one deal room. The buyer&rsquo;s payment goes
        to a multisig escrow wallet first — never straight to the seller.
      </p>
      <div
        className="lp-hero-in mt-9 flex flex-wrap items-center gap-3"
        style={{ animationDelay: "0.46s" }}
      >
        <SplitButton left="OPEN" right="THE APP" onClick={onOpenApp} />
        <button
          type="button"
          onClick={() => scrollToId("escrow")}
          className="lp-mono flex h-12 items-center rounded-lg bg-[#e7e3d8] px-6 text-sm font-bold tracking-wider text-[var(--lp-ink)] transition-colors duration-300 hover:bg-[#dedede]"
        >
          <RollingText text="SEE HOW IT WORKS" />
        </button>
      </div>
      <div
        className="lp-hero-in mt-14 hidden items-center gap-3 md:mt-[9svh] md:flex"
        style={{ animationDelay: "0.6s" }}
        aria-hidden="true"
      >
        <span className="flex h-6 w-6 items-center justify-center rounded-full border border-[var(--lp-dim)] text-[11px] text-[var(--lp-dim)]">
          ◎
        </span>
        <span className="lp-mono text-[11px] uppercase tracking-[0.22em] text-[var(--lp-dim)]">
          Scroll to dive in
        </span>
      </div>
    </>
  );

  const diveCircle = dive > 0 && (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#f1eee7]"
      style={{ width: `${circleVmax}vmax`, height: `${circleVmax}vmax` }}
    />
  );

  // Mobile: the copy flows first, then the vortex panel gets its own
  // pinned track — it sticks full-screen and dives exactly like desktop.
  // The cursor chip only checks that this track is still on screen (see
  // CursorChip), so it stays live over the panel in every scroll state
  // and the hero needs no zoom flag for it.
  if (!wide) {
    return (
      <div id="hero">
        <div className="px-4 pb-10 pt-24 sm:px-10 sm:pb-12 sm:pt-28">{copy}</div>
        <div ref={mobRef} data-hero-track="mobile" className="relative" style={{ height: "295vh" }}>
          <div
            data-hero-panel="true"
            data-progress={p.toFixed(4)}
            {...holdHandlers}
            className="lp-panel-in sticky top-0 flex h-[100svh] cursor-pointer items-center justify-center overflow-hidden bg-[var(--lp-panel)]"
          >
            {/* one canvas layer — dots fixed in screen space, letters
                as sprites, dive applied inside the draw (see
                VortexCanvas). The canvas covers the WHOLE panel: at
                rest the draw fits the spiral inside the short side,
                and as the dive zooms it grows to fill the panel
                edge-to-edge, exactly the reference's full-screen
                state. */}
            <div aria-hidden="true" className="absolute inset-0">
              <VortexCanvas assemble progressRef={pRef} holdRef={holdRef} activeRef={heroOnRef} dprCap={2} />
            </div>
            {diveCircle}
          </div>
        </div>
      </div>
    );
  }

  const panelStyle = {
    width: `${50 + grow * 50}%`,
  } as CSSProperties;
  const leftStyle: CSSProperties = {
    opacity: 1 - copyFade,
    transform: `translateY(${-copyFade * 48}px)`,
    pointerEvents: p > 0.25 ? "none" : "auto",
  };
  return (
    <div
      id="hero"
      ref={deskRef}
      data-hero-track="desktop"
      className="relative"
      style={{ height: "295vh" }}
    >
      <div className="sticky top-0 h-[100svh] overflow-hidden">
        {/* left copy — absolute left half; fades and lifts as the panel
            takes over the screen */}
        <div
          className="absolute left-0 top-0 flex h-full w-1/2 flex-col justify-end px-4 pb-[3.5svh] sm:px-10 lg:px-16"
          style={leftStyle}
        >
          {copy}
        </div>
        {/* black vortex panel — starts as the right half, widens to the
            full screen so the vortex centre lands mid-viewport */}
        <div
          data-hero-panel="true"
          data-progress={p.toFixed(4)}
          {...holdHandlers}
          className="lp-panel-in absolute right-0 top-0 flex h-full cursor-pointer items-center justify-center overflow-hidden bg-[var(--lp-panel)]"
          style={panelStyle}
        >
          {/* one canvas layer — dots fixed in screen space, letters as
              sprites in a single pass, dive applied inside the draw
              (see VortexCanvas). The canvas covers the WHOLE panel:
              at rest the draw fits the spiral inside the panel's
              short side, and as the panel widens to full screen the
              dive zoom grows the spiral to fill the viewport
              edge-to-edge, like the reference. */}
          <div aria-hidden="true" className="absolute inset-0">
            <VortexCanvas assemble progressRef={pRef} holdRef={holdRef} activeRef={heroOnRef} dprCap={2} />
          </div>
          {diveCircle}
        </div>
      </div>
    </div>
  );
}

/* ---------- rolling digit reel (ledger counter) ---------- */

function DigitReel({ value }: { value: number }) {
  return (
    <span className="inline-block h-[1em] w-[0.58em] overflow-hidden text-center align-baseline">
      <span
        className="flex flex-col transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]"
        style={{ transform: `translateY(${-value}em)` }}
      >
        {Array.from({ length: 10 }, (_, d) => (
          <span key={d} className="block h-[1em] leading-[1em]">
            {d}
          </span>
        ))}
      </span>
    </span>
  );
}

/* ---------- escrow ledger (pinned, rolling counter, highlighted rows) ---------- */

const STAGES: Array<{ title: string; tag: string; sub: string }> = [
  {
    title: "Deal created",
    tag: "Buyer + Seller",
    sub: "A buy-now or an accepted offer opens the deal room",
  },
  {
    title: "Escrow funded",
    tag: "ETH / SOL",
    sub: "Buyer pays price + platform fee to the escrow wallet; the admin verifies the tx on-chain before it counts as funded",
  },
  {
    title: "Asset delivered",
    tag: "Seller",
    sub: "Points, whitelist access, or the NFT is sent, with proof",
  },
  {
    title: "Buyer confirms",
    tag: "Buyer",
    sub: "The AI Admin verifies the payment and delivery evidence",
  },
  {
    title: "Multisig decides",
    tag: "Release / Refund",
    sub: "The owner approves release to the seller or a refund",
  },
];

function LedgerCard({ idx, q }: { idx: number; q: number }) {
  return (
          <div className="relative border border-dashed border-[#a9a595] px-4 py-5 sm:px-6">
            {["-top-2 -left-1", "-top-2 -right-1", "-bottom-2 -left-1", "-bottom-2 -right-1"].map(
              (pos) => (
                <span key={pos} aria-hidden="true" className={`lp-mono absolute ${pos} bg-[var(--lp-bg)] px-0.5 text-sm text-[#a9a595]`}>
                  +
                </span>
              ),
            )}
            <p className="lp-mono flex items-baseline justify-between border-b border-dashed border-[#a9a595] pb-4 text-[11px] font-bold uppercase tracking-[0.22em]">
              <span>Escrow flow</span>
              <span>Never skipped</span>
            </p>
            {/* progress line: fills in sync with the counter and the
                highlighted row as the pinned section scrolls */}
            <div aria-hidden="true" className="mt-3 h-[3px] w-full bg-[#232323]/10">
              <div
                className="h-full bg-[var(--lp-panel)] transition-[width] duration-200 ease-out"
                style={{ width: `${q * 100}%` }}
              />
            </div>
            {STAGES.map((stage, i) => {
              const active = i === idx;
              return (
                <div
                  key={stage.title}
                  className={`relative mt-4 px-2 py-2 transition-colors duration-300 ${
                    active ? "bg-[var(--lp-panel)] text-[#fcfcfc]" : ""
                  }`}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="lp-mono absolute -left-4 top-1/2 -translate-y-1/2 text-sm font-bold text-[var(--lp-ink)] sm:-left-6"
                    >
                      ▸
                    </span>
                  )}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-y-0 left-0 w-[3px] bg-[var(--lp-accent)]"
                    />
                  )}
                  <p className="lp-mono flex flex-wrap items-baseline gap-y-0.5 text-[13px] sm:text-sm">
                    <span className={active ? "" : "text-[var(--lp-dim)]"}>
                      Stage {String(i + 1).padStart(2, "0")}
                    </span>
                    <span className="mx-2 font-bold uppercase tracking-wide">{stage.title}</span>
                    <span aria-hidden="true" className="mx-1 min-w-3 flex-1 -translate-y-1 border-b border-dotted border-current opacity-50" />
                    <span className="uppercase">{stage.tag}</span>
                  </p>
                  <p className={`mt-1 text-[13px] leading-relaxed ${active ? "text-[#c9c6ba]" : "text-[var(--lp-dim)]"}`}>
                    {stage.sub}
                  </p>
                </div>
              );
            })}
            <p className="lp-mono mt-5 border-t border-dashed border-[#a9a595] pt-4 text-[11px] uppercase tracking-[0.18em] text-[var(--lp-dim)]">
              Payment is ETH or SOL only — from the buyer&rsquo;s own wallet,
              straight to the escrow address. The checkout shows the price,
              the admin-set platform fee %, and the total before anything is
              signed.
            </p>
          </div>
  );
}

function EscrowLedger() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const flowRef = useRef<HTMLElement>(null);
  const q = useElementProgress(wrapRef, 0.004);
  const enter = useEnterProgress(flowRef);
  const pinned = useMediaMin(1024);
  const idx = Math.min(STAGES.length - 1, Math.floor(q * STAGES.length));
  const num = Math.round(q * STAGES.length);

  const heading = (
    <>
      <h2 className="lp-h max-w-xl text-4xl leading-[1.08] sm:text-5xl">
        Sending first is how OTC deals go wrong. Every single time.
      </h2>
      <p className="mt-5 max-w-md text-base leading-relaxed text-[var(--lp-dim)]">
        It is the part nobody prices in: one side sends, the other side
        vanishes. Polaris removes the moment where trust is required —
        funds sit in escrow until every stage on the receipt has
        actually happened.
      </p>
    </>
  );
  const counter = (n: number) => (
    <>
      <p className="lp-h mt-14 leading-none text-[120px] sm:text-[210px] lg:mt-24 lg:text-[290px]" aria-hidden="true">
        ~0<DigitReel value={n} />
      </p>
      <p className="lp-mono mt-2 flex flex-wrap items-center gap-3 text-[11px] uppercase tracking-[0.22em]">
        Stages before funds can move
        <span className="rounded bg-[#e7e3d8] px-2 py-1 font-bold">No exceptions</span>
      </p>
    </>
  );

  // Below lg the two columns stack — and stacked, the copy + counter +
  // five-stage card is far taller than one phone viewport, so inside
  // the pinned 100svh frame (overflow hidden) the lower stages were
  // clipped for the entire pin. On phones and tablets the section
  // therefore flows in normal document order: heading, counter
  // (driven by the section entering the viewport), then the full
  // card, nothing cut off. The pinned desktop choreography is
  // untouched.
  if (!pinned) {
    const fIdx = Math.min(STAGES.length - 1, Math.floor(enter * STAGES.length));
    const fNum = Math.round(enter * STAGES.length);
    return (
      <section id="escrow" ref={flowRef} className="relative scroll-mt-24 px-4 py-16 sm:px-10 sm:py-20">
        <Reveal>
          {heading}
          {counter(fNum)}
        </Reveal>
        <div className="mt-10">
          <LedgerCard idx={fIdx} q={enter} />
        </div>
      </section>
    );
  }

  return (
    <section id="escrow" ref={wrapRef} className="relative" style={{ height: "340vh" }}>
      <div className="sticky top-0 flex h-[100svh] flex-col justify-center overflow-hidden px-4 py-16 sm:px-10 lg:px-20">
        <div className="grid items-start gap-10 lg:grid-cols-[1.12fr_0.88fr] lg:gap-16">
          <div>
            {heading}
            {counter(num)}
          </div>
          <LedgerCard idx={idx} q={q} />
        </div>
      </div>
    </section>
  );
}

/* ---------- ASCII letter field: assembles / dissolves between sections ---------- */

const ASCII_SET = "POLARISOTCESCROW·+×";

function AsciiField({ progress, invert = false }: { progress: number; invert?: boolean }) {
  // Characters reshuffle over time, like the reference's living dissolve:
  // a tick advances every ~160ms and a rotating subset of letters swaps.
  // The tick only runs while the field is near the viewport — off-screen
  // fields (there is one at every section edge) used to re-render their
  // 460 spans forever, saturating the main thread and starving pointer
  // effects like the cursor chip.
  const wrapRef = useRef<HTMLDivElement>(null);
  const [tick, setTick] = useState(0);
  const [active, setActive] = useState(true);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const en of entries) setActive(en.isIntersecting);
      },
      { rootMargin: "30% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setTick((t) => t + 1), 160);
    return () => clearInterval(id);
  }, [active]);
  const chars = useMemo(() => {
    const vh = typeof window !== "undefined" ? window.innerHeight : 800;
    // The field reaches ~44% of the viewport above the section edge.
    const spread = vh * 0.44;
    // 300 spans (was 460): each span is a DOM node the browser must
    // style and paint on every progress step, and there are several of
    // these fields on the page. At 300 the dissolve density still
    // reads the same; combined with the coarser 0.02 progress steps
    // the per-scroll render cost drops by an order of magnitude.
    return Array.from({ length: 300 }, (_, i) => {
      const s1 = ((i * 2654435761) % 1000) / 1000;
      const s2 = ((i * 40503 + 977) % 1000) / 1000;
      const s3 = ((i * 12289 + 311) % 1000) / 1000;
      // Pile up at the section edge (y=0) and thin out upward, like the
      // reference's dissolving boundary; a few letters land just inside.
      const y = -Math.pow(s2, 1.7) * spread + (s3 - 0.5) * 26;
      return {
        // Capped at 95%: a glyph placed at ~100% would paint past the
        // section's right edge and give phones a horizontal scrollbar.
        left: Math.min(95, s1 * 100),
        y,
        size: 8 + (i % 5) * 1.4,
        base: i % ASCII_SET.length,
        t: s3,
        inside: y >= 2,
        fade: Math.min(0.6, Math.abs(y) / (spread * 1.35)),
      };
    });
  }, []);
  return (
    <div ref={wrapRef} aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 z-10 h-0">
      {chars.map((c, i) => {
        // The visible edge advances with scroll progress; each letter's
        // threshold decides when it materialises.
        const vis = Math.min(1, Math.max(0, (progress * 1.25 - c.t) / 0.18));
        const flickers = (i + tick) % 6 === 0;
        const ch = flickers
          ? (ASCII_SET[(c.base + tick) % ASCII_SET.length] ?? "·")
          : (ASCII_SET[c.base] ?? "·");
        return (
          <span
            key={i}
            className="lp-mono absolute"
            style={{
              left: `${c.left}%`,
              top: c.y,
              fontSize: c.size,
              opacity: vis * (0.9 - c.fade),
              color: c.inside
                ? invert
                  ? "#232323"
                  : "#fcfcfc"
                : invert
                  ? "#fcfcfc"
                  : "#232323",
              transform: `translateY(${(1 - vis) * 12}px)`,
            }}
          >
            {ch}
          </span>
        );
      })}
    </div>
  );
}

/* A dissolve edge that measures its own entrance — dropped at the top of
   a section wherever a cream↔dark transition happens. */
function DissolveEdge({ invert = false }: { invert?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const enter = useEnterProgress(ref);
  return (
    <div ref={ref} aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 z-10">
      <AsciiField progress={enter} invert={invert} />
    </div>
  );
}

/* Faint wall of tiny mono phrases filling a dark section, like the
   reference's ASCII-text background. Original Polaris phrases only. */
const AsciiTexture = memo(function AsciiTexture() {
  const block = useMemo(
    () =>
      "ESCROW FUNDED · AI ADMIN VERIFIED · MULTISIG APPROVAL · DEAL ROOM RECORDED · FUNDS LOCKED · ".repeat(
        110,
      ),
    [],
  );
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      <p className="lp-mono h-full break-words text-[10px] leading-[1.9] tracking-[0.3em] text-[#fcfcfc] opacity-[0.08]">
        {block}
      </p>
    </div>
  );
});

/* ---------- content data ---------- */

function MonoTag({ children, dark = false }: { children: ReactNode; dark?: boolean }) {
  return (
    <p
      className={`lp-mono text-[11px] font-bold uppercase tracking-[0.22em] ${dark ? "text-[#a3a091]" : "text-[var(--lp-dim)]"}`}
    >
      {children}
    </p>
  );
}

const FEATURES: Array<{ no: string; title: string; body: string }> = [
  {
    no: "001",
    title: "Deal Room & Chat",
    body: "Every deal gets its own room: buyer–seller chat, the escrow status log, the payment tx, and the delivery proof — one place that can be re-read in full if anything is ever disputed.",
  },
  {
    no: "002",
    title: "AI Admin Verification",
    body: "The AI Admin reads the deal status, the payment tx hash, the delivery proof, and the chat history, then posts a verdict — SAFE, NEEDS MORE EVIDENCE, or HIGH RISK — with a recommendation. It holds no funds and cannot release any.",
  },
  {
    no: "003",
    title: "Multisig Approval",
    body: "Funds rest in a multisig escrow wallet. No release and no refund happens one-sidedly: every movement of money waits for multisig owner approval, after the buyer confirms or after a dispute is decided.",
  },
  {
    no: "004",
    title: "Dispute, Funds Stay Locked",
    body: "Delivery doesn't match, the asset never arrives, or the claims conflict? Either side can open a dispute once funds are in escrow. The money stays locked while the multisig decides release or refund, assisted by the AI Admin's verification.",
  },
  {
    no: "005",
    title: "Transparent Checkout",
    body: "Before a signature is ever requested, the checkout shows the full breakdown — listing price, platform fee, total — and the transaction is simulated first. If simulation fails, nothing is broadcast.",
  },
  {
    no: "006",
    title: "ETH & SOL Only",
    body: "Payment is crypto only: ETH on Ethereum mainnet or SOL on Solana mainnet, from the buyer's own wallet directly to the escrow address configured by the admin. No cash, no bank transfers, no other assets.",
  },
];

const SELLER_STEPS: Array<{ no: string; title: string; body: string }> = [
  {
    no: "01",
    title: "Create a listing",
    body: "Set the title, category (points, whitelist, or NFT), project, amount and unit, price, currency, and chain. The listing goes live in the OTC Market immediately.",
  },
  {
    no: "02",
    title: "Receive a purchase or an offer",
    body: "Buyers can buy at your ask price, or send a priced offer with a message. Accepting an offer turns it into a deal; other pending offers on that listing expire.",
  },
  {
    no: "03",
    title: "Deliver after escrow is funded",
    body: "Never deliver anything before the deal status reads Escrow Funded. Once the buyer's funds are locked, send the asset and record the delivery proof (tx hash / handover note).",
  },
  {
    no: "04",
    title: "Get paid on multisig release",
    body: "The buyer confirms receipt, the AI Admin verifies the evidence, and the multisig owner approves the release. The escrow funds go to you and the listing is marked sold.",
  },
];

const BUYER_STEPS: Array<{ no: string; title: string; body: string }> = [
  {
    no: "01",
    title: "Pick a listing in the OTC Market",
    body: "Browse live points, whitelist, and NFT listings. Check the project, the amount, the price, and the seller's name before you commit.",
  },
  {
    no: "02",
    title: "Buy now, or send an offer",
    body: "Tap Buy Now for a deal at the ask price, or send an offer at your price. The moment a deal forms, the deal room opens for you and the seller.",
  },
  {
    no: "03",
    title: "Pay escrow from your wallet",
    body: "At the deal-room checkout, choose ETH (Ethereum) or SOL (Solana), connect your wallet, review price + platform fee + total, simulate, then sign. The total goes to the escrow wallet address — not to the seller.",
  },
  {
    no: "04",
    title: "Confirm receipt, or open a dispute",
    body: "If the asset arrived as agreed, tap Confirm Received so the funds can be released. If the delivery goes wrong, open a dispute — the funds stay locked until the multisig decides.",
  },
];

/* Showcase cards: one per trade category. Each visual is an original
   letter-density render (a bitmap filled with the category's own word,
   over a faint dot field) — the same technique as the features glyph.
   Captions describe how the category actually trades in the app; there
   are no testimonials, user names, or invented results anywhere here. */
const SHOWCASE_CARDS: Array<{
  no: string;
  title: string;
  tag: string;
  caption: string;
  body: string;
  phrase: string;
  shape: "star" | "check" | "frame";
  art: string[];
}> = [
  {
    no: "001",
    title: "Airdrop Points",
    tag: "Not tokens yet",
    caption: "Points, traded before they are tokens",
    body: "Points from airdrop and loyalty programs that are not tokens yet. The seller lists the amount and the price; once the deal completes, the points move to the buyer's account as agreed in the deal room.",
    phrase: "POINTS",
    shape: "star",
    art: [
      ".............###.............",
      ".............###.............",
      "............#####............",
      "............#####............",
      "...........#######...........",
      "...........#######...........",
      "..........#########..........",
      ".###########################.",
      "..#########################..",
      "....#####################....",
      ".....###################.....",
      "......#################......",
      "......######.....######......",
      "......#####.......#####......",
      "......#####.......#####......",
      "......####.........####......",
    ],
  },
  {
    no: "002",
    title: "Whitelist Spots",
    tag: "Mint · Launchpad · Presale",
    caption: "A spot is a right: the wallet is what moves",
    body: "Whitelist / allowlist spots for NFT mints, launchpads, and presales. What changes hands is the right to the spot: the buyer's wallet gets registered or the access is transferred, following the origin project's mechanics.",
    phrase: "WHITELIST",
    shape: "check",
    art: [
      ".............................",
      "..........................##.",
      "........................##...",
      "......................##.....",
      "....................##.......",
      "..................##.........",
      "...##...........##...........",
      "....##........##.............",
      ".....##......##..............",
      "......##...##................",
      ".......#####.................",
      "........###..................",
      ".............................",
      ".............................",
    ],
  },
  {
    no: "003",
    title: "NFTs",
    tag: "Wallet to wallet",
    caption: "NFTs without a public marketplace in between",
    body: "NFTs traded wallet-to-wallet, without a public marketplace in between. The seller sends the NFT to the buyer's wallet after the buyer's payment is locked in escrow, and the transfer tx hash is recorded as proof.",
    phrase: "NFT",
    shape: "frame",
    art: [
      "#############################",
      "#...........................#",
      "#..#######################..#",
      "#..#.....................#..#",
      "#..#..........#..........#..#",
      "#..#.........###.........#..#",
      "#..#....#############....#..#",
      "#..#......#########......#..#",
      "#..#.......###.###.......#..#",
      "#..#.....................#..#",
      "#..#######################..#",
      "#...........................#",
      "#############################",
      ".............................",
    ],
  },
];

/* Typing strip under the showcase grid: example deal flows, typed out
   like the reference's typing quote cards — but these are worked
   examples of how a trade runs, labelled as examples, never presented
   as quotes from real users. */
const EXAMPLE_FLOWS: Array<{ label: string; text: string }> = [
  {
    label: "Example flow: Points",
    text: "A seller lists airdrop points from a loyalty program. The buyer pays ETH into escrow first. The points change hands only after the funds are locked.",
  },
  {
    label: "Example flow: Whitelist",
    text: "A whitelist spot for an upcoming mint is listed. Escrow holds the buyer's SOL while the seller registers the buyer's wallet. No delivery, no release.",
  },
  {
    label: "Example flow: NFT",
    text: "An NFT trades wallet-to-wallet, no public marketplace in between. The buyer confirms it arrived, the AI Admin checks the proof, the multisig releases the payment.",
  },
];

const FAQS: Array<{ q: string; a: string }> = [
  {
    q: "What can be traded on Polaris OTC?",
    a: "Three categories: airdrop points, whitelist spots (allowlist spots for mints, launchpads, and presales), and NFTs. Nothing outside those categories is facilitated by the app.",
  },
  {
    q: "How do payments work?",
    a: "Crypto only: ETH on Ethereum or SOL on Solana, from the buyer's own wallet straight to the escrow wallet address set by the admin. No cash, no bank transfers, no other assets. If the listing currency differs from the payment asset, conversion uses an agreed rate the buyer enters at checkout.",
  },
  {
    q: "What is the platform fee?",
    a: "The fee is a percentage of the deal price, set by the admin, and it is always shown in full at checkout — price, fee, and total — before the buyer signs anything. There are no charges beyond that breakdown.",
  },
  {
    q: "When does the seller get the money?",
    a: "After the buyer receives the asset and confirms it in the deal room, and the multisig owner approves the release. The escrow funds are then sent to the seller and the deal is marked complete.",
  },
  {
    q: "What if the seller never delivers?",
    a: "Open a dispute from the deal room and state the reason. Funds stay locked in escrow during the dispute; the AI Admin helps verify the evidence, and the multisig owner decides between a refund to the buyer or a release to the seller.",
  },
  {
    q: "Is the escrow a smart contract?",
    a: "No. Funds are held in a multisig escrow wallet, and releases and refunds are executed by the multisig owner from that wallet, with the decision recorded in the app. What the app enforces is the flow: money does not move before the deal's conditions are met and the multisig approves.",
  },
];

/* ---------- safeguards (dark, ASCII dissolve edge) ---------- */

function Safeguards() {
  const secRef = useRef<HTMLElement>(null);
  const enter = useEnterProgress(secRef);
  return (
    <section
      id="features"
      ref={secRef}
      className="relative scroll-mt-32 bg-[var(--lp-panel)] px-4 pb-16 pt-32 text-[#fcfcfc] sm:px-10 sm:pb-24 sm:pt-36 lg:px-20"
    >
      <AsciiField progress={enter} />
      <AsciiTexture />
      {/* The hand field as a panel in the section's right half,
          placed exactly where the reference's features panel sits
          (measured on the reference's own viewport): x 49.6-99.9%
          of the width, and inside the sticky band y 11-94.4% of
          the viewport height. Inside it, the user's own hand
          photograph is rendered as a tonal ASCII image: every
          cell's glyph comes from a density ramp chosen by that
          cell's averaged luminance (contrast-normalised,
          Floyd-Steinberg dithered), the photograph's dark
          backdrop is masked out instead of filled, and the
          silhouette spans the panel's full height, flush with
          its right edge, wrist running off the bottom-right
          corner — see AsciiHandField. The panel sticks in its
          band while the feature list scrolls beside it; the
          white LEARN MORE chip follows the cursor over it, and
          clicking re-runs the dither globally at once. */}
      {/* Only the button itself takes events, the rest of the
          layer stays transparent to the pointer; the copy below
          is wrapped in its own relative z-10 layer so it renders
          (and selects) above the field where they overlap. */}
      <div aria-hidden="false" className="pointer-events-none absolute inset-y-0 right-0 z-0 hidden w-[50.4%] lg:block">
        <div className="sticky top-[11vh] h-[83.4vh]">
          <div className="pointer-events-auto h-full">
            <AsciiHandField chip />
          </div>
        </div>
      </div>
      <div className="relative z-10">
        <Reveal>
          <MonoTag dark>The safeguards</MonoTag>
          <h2 className="lp-h mt-4 max-w-3xl text-4xl leading-[1.08] sm:text-5xl">
            Every safeguard already in place. So the deal can just happen.
          </h2>
          <p className="mt-6 max-w-2xl text-base leading-relaxed text-[#b9b6a9] sm:text-lg">
            One flow for every trade: a deal room that records everything, an
            AI Admin that checks the evidence, and a multisig that alone can
            move the money.
          </p>
        </Reveal>
        {/* The same hand field in flow on smaller screens, under the
            intro copy; tap it to re-run its dither. */}
        <div className="relative z-10 mt-10 h-[52vh] sm:h-[68vh] lg:hidden">
          <AsciiHandField />
        </div>
      </div>
      <div className="relative z-10 mt-12 sm:mt-16 lg:max-w-[50%]">
        {FEATURES.map((feat, i) => (
          <Reveal
            key={feat.no}
            delay={60}
            className={`mb-12 last:mb-0 sm:mb-16 ${["", "md:ml-36", "md:ml-72"][i % 3] ?? ""}`}
          >
            <p className="lp-mono text-sm font-bold tracking-widest">
              {feat.no} <span className="text-[#a3a091]">/</span>{" "}
              <span className="uppercase">{feat.title}</span>
            </p>
            <p className="mt-3 max-w-md text-[15px] leading-relaxed text-[#b9b6a9]">
              {feat.body}
            </p>
          </Reveal>
        ))}
      </div>
    </section>
  );
}

/* ---------- deal record explorer (the reference's repo explorer, Polaris way)
   An IDE-shaped browser over the record a deal leaves behind: file tree on
   the left, the selected file's entries in the middle, a minimap strip on
   the right, a terminal strip along the bottom. Every line describes what
   the app itself writes as a deal happens — no invented transactions. --- */

type ExplorerFile = {
  group: string;
  name: string;
  title: string;
  rows: Array<[string, string]>;
};

const EXPLORER_FILES: ExplorerFile[] = [
  {
    group: "deal-room",
    name: "chat.log",
    title: "Buyer–seller chat",
    rows: [
      ["WHO", "The buyer and the seller, by display name"],
      ["CONTENT", "Every message in the deal, in the order it was sent"],
      ["WHY IT EXISTS", "In a dispute, the whole conversation can be re-read — nothing lives in a private chat elsewhere"],
    ],
  },
  {
    group: "deal-room",
    name: "status.log",
    title: "Deal status history",
    rows: [
      ["FLOW", "Deal created → escrow funded → delivered → confirmed → multisig decides"],
      ["BRANCHES", "A dispute can open once funds are in escrow; it ends in release or refund"],
      ["WRITTEN BY", "The app, at the moment each step happens"],
    ],
  },
  {
    group: "escrow",
    name: "payment.tx",
    title: "The buyer's escrow payment",
    rows: [
      ["ASSET", "ETH on Ethereum, or SOL on Solana — nothing else"],
      ["FROM", "The buyer's own connected wallet"],
      ["TO", "The escrow wallet — its address is set by the admin, never by the seller"],
      ["AMOUNT", "Listing price + platform fee — the fee and total are calculated by the server from the deal and the admin's fee setting, never by the buyer's app"],
      ["BEFORE SIGNING", "The transaction is simulated first; a failed simulation is never broadcast"],
      ["RECORDED", "The tx hash is stored on the deal the moment the payment lands — as PENDING VERIFICATION, not as funded"],
      ["VERIFIED BY", "The admin, manually on-chain: recipient, asset, amount, chain and confirmations must all check out before the payment counts"],
      ["REUSE", "A tx hash can only ever fund one deal; a hash the admin rejects is burned and can never be recorded again"],
      ["EFFECT", "Only a verified payment moves the deal to ESCROW FUNDED — only then may the seller deliver"],
    ],
  },
  {
    group: "escrow",
    name: "fee-breakdown.txt",
    title: "What the buyer actually pays",
    rows: [
      ["LISTING PRICE", "Set by the seller"],
      ["PLATFORM FEE", "A percentage of the price, set by the admin"],
      ["TOTAL", "Price + fee — the single amount sent to escrow"],
      ["HIDDEN CHARGES", "None. The checkout shows the full breakdown before any signature"],
    ],
  },
  {
    group: "verification",
    name: "ai-verdict.md",
    title: "AI Admin verification",
    rows: [
      ["READS", "Deal status, the payment tx, the delivery proof, and the chat history"],
      ["POSTS", "SAFE, NEEDS MORE EVIDENCE, or HIGH RISK — with a recommendation"],
      ["POWER", "Advisory only. The AI Admin holds no funds and cannot release or refund any"],
    ],
  },
  {
    group: "verification",
    name: "delivery-proof.txt",
    title: "Proof the asset moved",
    rows: [
      ["FROM", "The seller — only after the deal reads ESCROW FUNDED"],
      ["CONTENT", "A tx hash or handover note for the points, the whitelist spot, or the NFT"],
      ["CHECKED BY", "The buyer on receipt, and the AI Admin during verification"],
    ],
  },
  {
    group: "multisig",
    name: "decision.log",
    title: "The multisig decision",
    rows: [
      ["WHO DECIDES", "The multisig owner — never the buyer, the seller, or the AI alone"],
      ["RELEASE", "After the buyer confirms receipt, escrow pays the seller"],
      ["REFUND", "After a dispute is decided for the buyer, escrow pays the buyer back"],
      ["RECORDED", "The decision and the deal's final status are stored on the deal"],
    ],
  },
];

const EXPLORER_GROUPS = ["deal-room", "escrow", "verification", "multisig"];

function DealExplorer() {
  const [sel, setSel] = useState(2);
  const file = EXPLORER_FILES[sel];
  if (!file) return null;
  let lineNo = 0;
  return (
    <section
      id="repo"
      className="relative scroll-mt-32 border-t border-dashed border-white/15 bg-[var(--lp-panel)] px-4 pb-16 pt-12 text-[#fcfcfc] sm:px-10 sm:pb-24 sm:pt-14 lg:px-20"
    >
      <AsciiTexture />
      <div className="relative">
        <div className="lp-mono flex items-baseline justify-between gap-4 pb-5 text-[11px] font-bold uppercase tracking-[0.22em]">
          <span className="text-[#a3a091]">Polaris / Deal Record</span>
          <span className="hidden text-center sm:block">This is the actual deal record.</span>
          <span className="text-[#a3a091]">{EXPLORER_FILES.length} files</span>
        </div>

        <div className="border border-white/15 bg-[#1d1d1d]">
          <div className="grid lg:grid-cols-[230px_1fr_44px]">
            {/* file tree */}
            <div className="border-b border-white/10 py-3 lg:border-b-0 lg:border-r">
              {EXPLORER_GROUPS.map((group) => (
                <div key={group} className="mb-2 last:mb-0">
                  <p className="lp-mono px-4 pb-1 pt-2 text-[10px] uppercase tracking-[0.2em] text-[#a3a091]">
                    ▸ {group}
                  </p>
                  {EXPLORER_FILES.map((f, i) =>
                    f.group === group ? (
                      <button
                        key={f.name}
                        type="button"
                        aria-pressed={i === sel}
                        onClick={() => setSel(i)}
                        className={`lp-mono block min-h-0 w-full px-4 py-[5px] text-left text-xs tracking-wide transition-colors duration-200 ${
                          i === sel
                            ? "bg-[#fcfcfc] font-bold text-[#232323]"
                            : "text-[#c9c6ba] hover:bg-white/10 hover:text-white"
                        }`}
                      >
                        {f.name}
                      </button>
                    ) : null,
                  )}
                </div>
              ))}
            </div>

            {/* file contents */}
            <div className="min-w-0 px-4 py-5 sm:px-6">
              <p className="lp-mono text-[11px] uppercase tracking-[0.2em] text-[#a3a091]">
                {file.group} / {file.name}
              </p>
              <h3 className="lp-h mt-2 text-2xl leading-tight sm:text-3xl">{file.title}</h3>
              <div className="mt-6">
                {file.rows.map(([k, v]) => {
                  lineNo += 1;
                  const n = lineNo;
                  return (
                    <p key={k} className="lp-mono flex gap-4 py-[5px] text-xs leading-relaxed sm:text-[13px]">
                      <span className="w-7 shrink-0 select-none text-right text-[#6d6a5e]">{n}</span>
                      <span className="w-32 shrink-0 font-bold uppercase tracking-wide text-[#fcfcfc] max-sm:hidden">
                        {k}
                      </span>
                      <span className="min-w-0 text-[#c9c6ba]">
                        <span className="font-bold uppercase text-[#fcfcfc] sm:hidden">{k} — </span>
                        {v}
                      </span>
                    </p>
                  );
                })}
              </div>
            </div>

            {/* minimap strip */}
            <div aria-hidden="true" className="relative hidden border-l border-white/10 py-4 lg:block">
              <div className="flex flex-col items-center gap-[3px] px-2">
                {Array.from({ length: 46 }, (_, i) => (
                  <span
                    key={i}
                    className="block h-[2px] rounded-sm bg-[#fcfcfc]/25"
                    style={{ width: `${8 + ((i * 37) % 20)}px` }}
                  />
                ))}
              </div>
              <span
                className="absolute left-1 right-1 border border-[#fcfcfc]/60 bg-white/5 transition-all duration-500"
                style={{
                  top: `${8 + (sel / Math.max(1, EXPLORER_FILES.length - 1)) * 68}%`,
                  height: "18%",
                }}
              />
            </div>
          </div>

          {/* terminal strip */}
          <div className="lp-mono flex flex-wrap items-baseline justify-between gap-2 border-t border-white/10 px-4 py-3 text-[11px] tracking-wide text-[#a3a091] sm:px-6">
            <span>
              <span className="text-[#fcfcfc]">polaris</span> — every entry above is
              written by the app as the deal happens
            </span>
            <span className="uppercase">Escrow · AI Admin · Multisig</span>
          </div>
        </div>

        <div className="lp-mono mt-4 flex flex-wrap items-baseline justify-between gap-2 text-[11px] uppercase tracking-[0.2em] text-[#a3a091]">
          <span>Deal room · Recorded in full</span>
          <span>No step exists off the record</span>
        </div>
      </div>
    </section>
  );
}

/* ---------- FAQ (dark, sticky heading, single-open accordion) ---------- */

function FaqSection() {
  const [open, setOpen] = useState(0);
  return (
    <section id="faq" className="relative scroll-mt-32 bg-[var(--lp-panel)] px-4 py-16 text-[#fcfcfc] sm:px-10 sm:py-24 lg:px-20">
      <DissolveEdge />
      <AsciiTexture />
      <div className="relative grid gap-12 lg:grid-cols-[1fr_1.4fr]">
        <div className="lg:sticky lg:top-32 lg:self-start">
          <Reveal>
            <MonoTag dark>FAQ</MonoTag>
            <h2 className="lp-h mt-4 text-4xl leading-[1.08] sm:text-5xl">
              Before your first deal.
            </h2>
            <p className="mt-5 max-w-sm text-[15px] leading-relaxed text-[#b9b6a9]">
              The short version of how Polaris OTC works — payments, fees,
              releases, disputes, and what the escrow actually is.
            </p>
          </Reveal>
        </div>
        <div>
          {FAQS.map((faq, i) => {
            const isOpen = open === i;
            return (
              <div key={faq.q} className={`border-t border-dashed border-white/20 ${i === FAQS.length - 1 ? "border-b" : ""}`}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpen(isOpen ? -1 : i)}
                  className="flex w-full items-baseline gap-4 py-5 text-left"
                >
                  <span className="lp-mono shrink-0 text-xs font-bold tracking-widest text-[#a3a091]">
                    Q.{String(i + 1).padStart(3, "0")}
                  </span>
                  <span className="lp-mono flex-1 text-sm font-bold uppercase tracking-wide">
                    {faq.q}
                  </span>
                  <span
                    aria-hidden="true"
                    className={`lp-mono shrink-0 text-lg leading-none text-[#a3a091] transition-transform duration-300 ${isOpen ? "rotate-45" : ""}`}
                  >
                    +
                  </span>
                </button>
                {isOpen && (
                  <p className="max-w-2xl pb-6 pl-10 pr-2 text-[15px] leading-relaxed text-[#b9b6a9] sm:pl-16">
                    {faq.a}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

/* ---------- closing vortex CTA: spiral opens into a cream circle ---------- */

function ClosingCta({ onOpenApp }: { onOpenApp: () => void }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const p = useElementProgress(wrapRef, 0.002);
  const wide = useWide();
  // The zoom lives INSIDE the canvas draw (progressRef), never in a
  // CSS transform on the canvas element: a CSS scale upscales the
  // already-rasterised backing store, which is exactly the blurry,
  // pixelated lettering the user photographed around this section's
  // cream circle. Inside the draw, the scale is a number and the
  // glyph atlas raises its raster tier to cover it, so the letters
  // at the screen edges stay sharp at every depth.
  const pRef = useRef(0);
  pRef.current = p;

  if (!wide) {
    // Mobile gets the SAME pinned dive as desktop — it used to get a
    // static fallback (a small spinning vortex over a fixed cream
    // pill), which is why the closing section had no zoom on phones
    // while the hero's mobile track dives exactly like desktop. The
    // track is a little shorter than desktop's and the circle grows
    // to 150vmin (portrait vmin = width, so the disc still swallows
    // the content block whole) — everything else, the in-canvas zoom
    // via progressRef and the grow/content curves, is shared.
    const mGrow = Math.min(1, Math.max(0, (p - 0.3) / 0.7));
    const mCircle = mGrow * 150; // vmin
    const mContent = Math.min(1, Math.max(0, (mGrow - 0.55) / 0.45));
    return (
      <div id="closing" ref={wrapRef} className="relative" style={{ height: "260vh" }}>
        <div className="sticky top-0 flex h-[100svh] items-center justify-center overflow-hidden bg-[var(--lp-panel)]">
          <div className="absolute inset-0" style={{ opacity: 1 - mGrow * 0.35 }}>
            <VortexCanvas progressRef={pRef} dprCap={2} />
          </div>
          <div
            className="absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-[#f1eee7] text-center text-[var(--lp-ink)]"
            style={{ width: `${mCircle}vmin`, height: `${mCircle}vmin` }}
          >
            <div
              className="flex w-[78vw] max-w-[320px] flex-col items-center px-4"
              style={{ opacity: mContent, pointerEvents: mContent > 0.6 ? "auto" : "none" }}
            >
              <p className="lp-mono text-[10px] font-bold uppercase tracking-[0.22em] text-[var(--lp-dim)]">
                The market is open
              </p>
              <h2 className="lp-h mt-3 text-[30px] leading-[1.12]">
                Trade without sending first.
              </h2>
              <div className="mt-6">
                <SplitButton left="OPEN" right="THE APP" onClick={onOpenApp} />
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const grow = Math.min(1, Math.max(0, (p - 0.3) / 0.7));
  const circleSize = grow * 135; // vmin
  const contentOpacity = Math.min(1, Math.max(0, (grow - 0.55) / 0.45));
  return (
    <div id="closing" ref={wrapRef} className="relative" style={{ height: "280vh" }}>
      <div className="sticky top-0 flex h-[100svh] items-center justify-center overflow-hidden bg-[var(--lp-panel)]">
        {/* full-screen canvas; the dive zoom + rotation are computed
            in the draw from pRef (fill-scale, tiered glyph atlas), so
            nothing here is ever a scaled raster. Only the opacity
            fade stays on the wrapper — opacity does not resample. */}
        <div
          className="absolute inset-0"
          style={{ opacity: 1 - grow * 0.35 }}
        >
          <VortexCanvas progressRef={pRef} dprCap={2} />
        </div>
        <div
          className="absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-[#f1eee7] text-center text-[var(--lp-ink)]"
          style={{ width: `${circleSize}vmin`, height: `${circleSize}vmin` }}
        >
          <div
            className="flex max-w-md flex-col items-center px-8"
            style={{ opacity: contentOpacity, pointerEvents: contentOpacity > 0.6 ? "auto" : "none" }}
          >
            <p className="lp-mono text-[11px] font-bold uppercase tracking-[0.22em] text-[var(--lp-dim)]">
              The market is open
            </p>
            <h2 className="lp-h mt-4 text-4xl leading-[1.08] sm:text-5xl">
              Trade without sending first.
            </h2>
            <p className="mt-4 text-[15px] leading-relaxed text-[var(--lp-dim)]">
              List your first asset, or take a deal that is already live —
              escrow holds the money until the asset lands.
            </p>
            <div className="mt-7">
              <SplitButton left="OPEN" right="THE APP" onClick={onOpenApp} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------- showcase: letter-density ASCII render ---------- */

/* A bitmap filled with a repeating word: '#' cells become letters of the
   word at varying brightness, '.' cells become faint dots — an original
   Polaris take on the reference's ASCII-rendered showcase images. */
function AsciiRender({ art, phrase }: { art: string[]; phrase: string }) {
  return (
    <pre
      aria-hidden="true"
      className="lp-mono select-none whitespace-pre text-center text-[10px] leading-[1.25] tracking-[0.22em] text-[#fcfcfc] min-[420px]:text-[11px] sm:text-[13px] lg:text-[15px]"
    >
      {art.map((row, r) => (
        <div key={r}>
          {row.split("").map((cell, c) => {
            if (cell === "#") {
              const ch = phrase[(r * 3 + c) % phrase.length] ?? "·";
              const bright = ((r * 29 + c * 13) % 10) / 10;
              return (
                <span key={c} style={{ opacity: 0.5 + bright * 0.5 }}>
                  {ch}
                </span>
              );
            }
            if (cell === ".") {
              return (
                <span key={c} style={{ opacity: 0.16 }}>
                  ·
                </span>
              );
            }
            return <span key={c}> </span>;
          })}
        </div>
      ))}
    </pre>
  );
}

/* The coloured original under the ASCII: on hover the letter render
   dissolves and this Polaris visual — drawn in the landing's own palette
   (orange accent, cream, panel black) — fades in underneath. */
function ColorArt({ shape }: { shape: "star" | "check" | "frame" }) {
  return (
    <svg viewBox="0 0 240 170" className="h-auto w-[62%] max-w-[300px]" aria-hidden="true">
      {shape === "star" && (
        <path
          d="M120 8 L134 66 L196 54 L148 96 L178 150 L120 118 L62 150 L92 96 L44 54 L106 66 Z"
          fill="#ff9100"
        />
      )}
      {shape === "check" && (
        <>
          <path
            d="M38 92 L92 140 L204 30"
            fill="none"
            stroke="#f1eee7"
            strokeWidth="17"
            strokeLinecap="square"
          />
          <circle cx="204" cy="146" r="10" fill="#ff9100" />
        </>
      )}
      {shape === "frame" && (
        <>
          <rect x="18" y="14" width="204" height="142" fill="none" stroke="#f1eee7" strokeWidth="7" />
          <rect x="40" y="36" width="160" height="98" fill="none" stroke="#f1eee7" strokeWidth="2.5" strokeDasharray="5 7" />
          <path
            d="M120 52 L128 76 L154 70 L134 88 L144 112 L120 98 L96 112 L106 88 L86 70 L112 76 Z"
            fill="#ff9100"
          />
        </>
      )}
    </svg>
  );
}

function ShowcaseCard({
  card,
  onOpenApp,
  delay = 0,
}: {
  card: (typeof SHOWCASE_CARDS)[number];
  onOpenApp: () => void;
  delay?: number;
}) {
  // The dashed metadata chip follows the cursor inside the card, like
  // the reference's card tooltip.
  const [chipPos, setChipPos] = useState<{ x: number; y: number } | null>(null);
  return (
    <Reveal delay={delay}>
      <div className="group">
        <p className="lp-mono flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-[11px] font-bold uppercase tracking-[0.22em] text-[#a3a091]">
          <span>
            {card.no} <span className="text-[#6d6a5e]">/</span>{" "}
            <span className="text-[#fcfcfc]">{card.title}</span>
          </span>
          <span className="text-right normal-case tracking-[0.14em]">{card.tag}</span>
        </p>
        <button
          type="button"
          onClick={onOpenApp}
          onPointerMove={(e) => {
            if (e.pointerType !== "mouse") return;
            const r = e.currentTarget.getBoundingClientRect();
            const cx = e.clientX - r.left;
            const cy = e.clientY - r.top;
            // The follower card is ~370x98 and stays clamped fully
            // inside the card media: it trails the cursor at +16/+16
            // until an edge pushes it back in.
            const w = Math.min(370, r.width - 16);
            const h = 98;
            setChipPos({
              x: Math.min(Math.max(cx + 16, 8), Math.max(8, r.width - w - 8)),
              y: Math.min(Math.max(cy + 16, 8), Math.max(8, r.height - h - 8)),
            });
          }}
          onPointerLeave={() => setChipPos(null)}
          aria-label={`Open the app: browse ${card.title} listings`}
          className="relative mt-3 block w-full overflow-hidden border border-white/15 bg-[#1d1d1d] px-3 py-7 text-left transition-colors duration-300 hover:border-white/35 sm:px-5"
          style={{
            backgroundImage:
              "radial-gradient(rgba(252,252,252,0.10) 1px, transparent 1.4px)",
            backgroundSize: "15px 15px",
          }}
        >
          {/* ASCII render dissolves into the coloured original on hover */}
          <span className="block transition-opacity duration-500 group-hover:opacity-0">
            <AsciiRender art={card.art} phrase={card.phrase} />
          </span>
          <span className="pointer-events-none absolute inset-0 flex scale-95 items-center justify-center opacity-0 transition-all duration-500 group-hover:scale-100 group-hover:opacity-100">
            <ColorArt shape={card.shape} />
          </span>
          {/* metadata card following the cursor inside the card media
              (~370x98, clamped inside) — real escrow facts, no invented
              credits or results */}
          <span
            className="lp-mono pointer-events-none absolute left-0 top-0 hidden h-[98px] w-[370px] max-w-[calc(100%-16px)] flex-col justify-center gap-1 bg-[#fcfcfc] px-4 text-left text-[11px] font-bold uppercase leading-[1.6] tracking-[0.12em] text-[#232323] transition-opacity duration-200 min-[560px]:flex"
            style={{
              opacity: chipPos ? 1 : 0,
              transform: chipPos
                ? `translate(${chipPos.x}px, ${chipPos.y}px)`
                : undefined,
            }}
          >
            <span>Paid in: ETH / SOL</span>
            <span>Held by: Multisig escrow</span>
            <span>Released: After delivery + confirmation</span>
          </span>
        </button>
        <p className="lp-mono mt-4 text-[11px] font-bold uppercase tracking-[0.18em] text-[#c9c6ba]">
          {card.caption}
        </p>
        <p className="mt-2 max-w-xl text-[15px] leading-relaxed text-[#a3a091]">
          {card.body}
        </p>
      </div>
    </Reveal>
  );
}

/* ---------- showcase: typing example strip ---------- */

function TypewriterStrip() {
  const [idx, setIdx] = useState(0);
  const [count, setCount] = useState(0);
  const [phase, setPhase] = useState<"typing" | "hold" | "deleting">("typing");
  const [reduced] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  // The typing loop re-renders every ~21ms; off-screen it used to run
  // forever for nobody. It now only ticks while the strip is near the
  // viewport and resumes mid-word when the reader comes back.
  const wrapRef = useRef<HTMLDivElement>(null);
  const active = useOnScreen(wrapRef, "30% 0px");
  const flow = EXAMPLE_FLOWS[idx] ?? EXAMPLE_FLOWS[0]!;
  const full = flow.text;

  useEffect(() => {
    if (reduced || !active) return;
    let t: ReturnType<typeof setTimeout>;
    if (phase === "typing") {
      if (count < full.length) {
        t = setTimeout(() => setCount((c) => c + 1), 21);
      } else {
        t = setTimeout(() => setPhase("hold"), 60);
      }
    } else if (phase === "hold") {
      t = setTimeout(() => setPhase("deleting"), 2800);
    } else if (count > 0) {
      t = setTimeout(() => setCount((c) => Math.max(0, c - 3)), 7);
    } else {
      setIdx((i) => (i + 1) % EXAMPLE_FLOWS.length);
      setPhase("typing");
    }
    return () => clearTimeout(t);
  }, [count, phase, full, reduced, active]);

  const go = (next: number) => {
    const n =
      ((next % EXAMPLE_FLOWS.length) + EXAMPLE_FLOWS.length) %
      EXAMPLE_FLOWS.length;
    setIdx(n);
    setCount(reduced ? (EXAMPLE_FLOWS[n]?.text.length ?? 0) : 0);
    setPhase("typing");
  };

  const shown = reduced ? full : full.slice(0, count);
  return (
    <div ref={wrapRef} className="border border-white/15 bg-[#2b2b2b] px-5 py-7 sm:px-8 sm:py-9">
      <div className="flex items-baseline justify-between gap-3">
        <p className="lp-mono text-[11px] font-bold uppercase tracking-[0.22em] text-[#a3a091]">
          {flow.label}
        </p>
        <p className="lp-mono shrink-0 text-[11px] uppercase tracking-[0.18em] text-[#6d6a5e]">
          Worked example, not a user quote
        </p>
      </div>
      <p
        aria-label={full}
        className="lp-h mt-5 min-h-[7.5rem] text-[26px] leading-[1.18] text-[#fcfcfc] sm:min-h-[8.5rem] sm:text-4xl lg:text-[42px]"
      >
        <span aria-hidden="true">{shown}</span>
        <span
          aria-hidden="true"
          className="lp-caret ml-1 inline-block h-[0.85em] w-[3px] translate-y-[0.1em] bg-[#fcfcfc]"
        />
      </p>
      <div className="lp-mono mt-6 flex items-center justify-center gap-4 text-xs font-bold tracking-[0.2em] text-[#c9c6ba]">
        <button
          type="button"
          onClick={() => go(idx - 1)}
          aria-label="Previous example flow"
          className="px-2 py-1 transition-colors hover:text-white"
        >
          [&lt;]
        </button>
        <span>
          {String(idx + 1).padStart(2, "0")} / {String(EXAMPLE_FLOWS.length).padStart(2, "0")}
        </span>
        <button
          type="button"
          onClick={() => go(idx + 1)}
          aria-label="Next example flow"
          className="px-2 py-1 transition-colors hover:text-white"
        >
          [&gt;]
        </button>
      </div>
    </div>
  );
}

/* ---------- main landing ---------- */

export function Landing({
  onOpenApp,
  onOpenAdmin,
}: {
  onOpenApp: () => void;
  onOpenAdmin: () => void;
}) {
  const pageP = usePageProgress();
  const footerRef = useRef<HTMLElement>(null);
  const footerEnter = useEnterProgress(footerRef);
  return (
    <div className="lp min-h-screen">
      <LandingNav onOpenApp={onOpenApp} />
      <Minimap />
      <CursorChip />

      <Hero onOpenApp={onOpenApp} />

      <EscrowLedger />

      <Safeguards />

      <DealExplorer />

      {/* ===== HOW IT WORKS ===== */}
      <section id="how" className="relative scroll-mt-32 px-4 py-16 sm:px-10 sm:py-20 lg:px-20">
        <DissolveEdge invert />
        <Reveal>
          <MonoTag>How it works</MonoTag>
          <h2 className="lp-h mt-4 max-w-3xl text-4xl leading-[1.08] sm:text-5xl">
            Sellers list. Buyers pay escrow. Everything else is recorded.
          </h2>
        </Reveal>
        <div className="mt-12 grid gap-10 lg:grid-cols-2">
          {[
            { title: "For Sellers", steps: SELLER_STEPS },
            { title: "For Buyers", steps: BUYER_STEPS },
          ].map((col) => (
            <Reveal key={col.title}>
              <div className="relative border border-dashed border-[#a9a595] px-5 py-6 sm:px-7">
                {["-top-2 -left-1", "-top-2 -right-1", "-bottom-2 -left-1", "-bottom-2 -right-1"].map(
                  (pos) => (
                    <span key={pos} aria-hidden="true" className={`lp-mono absolute ${pos} bg-[var(--lp-bg)] px-0.5 text-sm text-[#a9a595]`}>
                      +
                    </span>
                  ),
                )}
                <p className="lp-mono flex items-baseline justify-between text-[11px] font-bold uppercase tracking-[0.22em]">
                  <span>{col.title}</span>
                  <span className="text-[var(--lp-dim)]">4 steps</span>
                </p>
                {col.steps.map((step) => (
                  <div key={step.no} className="mt-5 border-t border-dashed border-[#a9a595] pt-5">
                    <p className="lp-mono text-sm">
                      <span className="font-bold">{step.no}</span>
                      <span className="mx-2 text-[var(--lp-dim)]">/</span>
                      <span className="font-bold uppercase tracking-wide">{step.title}</span>
                    </p>
                    <p className="mt-2 text-sm leading-relaxed text-[var(--lp-dim)]">{step.body}</p>
                  </div>
                ))}
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* ===== FEE CARD (dark, wide, dashed divider) ===== */}
      <section id="fees" className="scroll-mt-32 px-4 pb-16 sm:px-10 sm:pb-20 lg:px-20">
        <Reveal>
          <div className="bg-[var(--lp-panel)] px-5 py-10 text-[#fcfcfc] sm:px-10 sm:py-12 lg:px-14">
            <div className="grid gap-10 lg:grid-cols-2">
              <div>
                <MonoTag dark>Platform fee</MonoTag>
                <h2 className="lp-h mt-4 text-4xl leading-[1.08] sm:text-5xl">
                  One fee. Shown in full before you sign.
                </h2>
                <p className="mt-5 max-w-md text-[15px] leading-relaxed text-[#b9b6a9]">
                  The platform fee is a percentage of the deal price, set by
                  the admin. It is never hidden and never added later — the
                  checkout breaks the whole payment down before the wallet
                  asks for a signature, and the transaction is simulated
                  first.
                </p>
                <div className="mt-8">
                  <SplitButton left="OPEN" right="THE APP" tone="light" onClick={onOpenApp} />
                </div>
              </div>
              <div className="lg:border-l lg:border-dashed lg:border-white/25 lg:pl-14 lg:pt-14">
                {[
                  ["Listing price", "Set by the seller"],
                  ["Platform fee", "% of price — set by the admin"],
                  ["Paid in", "ETH (Ethereum) or SOL (Solana)"],
                ].map(([k, v]) => (
                  <p key={k} className="lp-mono flex items-baseline py-3 text-sm">
                    <span className="font-bold uppercase tracking-wide">{k}</span>
                    <span aria-hidden="true" className="mx-2 flex-1 -translate-y-1 border-b border-dotted border-current opacity-40" />
                    <span className="text-right uppercase text-[#c9c6ba]">{v}</span>
                  </p>
                ))}
                <div className="border-t border-dashed border-white/30 pt-4">
                  <p className="lp-mono flex items-baseline text-sm">
                    <span className="font-bold uppercase tracking-wide">Total to escrow</span>
                    <span aria-hidden="true" className="mx-2 flex-1 -translate-y-1 border-b border-dotted border-current opacity-40" />
                    <span className="text-right font-bold uppercase">Price + fee</span>
                  </p>
                  <p className="mt-4 text-[13px] leading-relaxed text-[#b9b6a9]">
                    Holding or staking the upcoming Polaris token is planned
                    to reduce this fee when you sell — details are announced
                    before the token launches. See the token section below.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </Reveal>
      </section>

      {/* ===== SHOWCASE / WHAT TRADES (dark, ASCII cards + typing strip) ===== */}
      <section
        id="about"
        className="relative scroll-mt-32 bg-[var(--lp-panel)] px-4 py-16 text-[#fcfcfc] sm:px-10 sm:py-24 lg:px-20"
      >
        <DissolveEdge />
        <AsciiTexture />
        <div className="relative">
          <div className="grid gap-10 lg:grid-cols-2 lg:gap-16">
            <Reveal>
              <MonoTag dark>Showcase: What trades here</MonoTag>
              <h2 className="lp-h mt-4 max-w-xl text-4xl leading-[1.08] sm:text-5xl">
                An OTC market for the assets exchanges don&rsquo;t list.
              </h2>
            </Reveal>
            <Reveal delay={100}>
              <p className="max-w-xl text-base leading-relaxed text-[#b9b6a9] sm:text-lg lg:pt-10">
                Airdrop points, whitelist spots, and plenty of NFTs change
                hands through chats and manual arrangements — a pattern built
                for scams, because one side always has to send first. Polaris
                OTC replaces it with a recorded escrow flow: a clear listing,
                a payment held by a neutral escrow, a deal room for every
                piece of evidence, and a release decision nobody can take
                alone.
              </p>
              <div className="mt-8">
                <SplitButton left="BROWSE" right="THE MARKET" tone="light" onClick={onOpenApp} />
              </div>
            </Reveal>
          </div>

          <div className="mt-16 grid gap-x-10 gap-y-14 lg:grid-cols-2">
            {SHOWCASE_CARDS.map((card, i) => (
              <ShowcaseCard key={card.no} card={card} onOpenApp={onOpenApp} delay={i * 80} />
            ))}
            <Reveal delay={240}>
              <div className="group">
                <p className="lp-mono flex items-baseline justify-between gap-3 text-[11px] font-bold uppercase tracking-[0.22em] text-[#a3a091]">
                  <span>
                    → <span className="text-[#6d6a5e]">/</span>{" "}
                    <span className="text-[#fcfcfc]">The Market</span>
                  </span>
                  <span className="text-right normal-case tracking-[0.14em]">Live listings</span>
                </p>
                <div className="mt-3 flex min-h-[16rem] flex-col justify-between border border-dashed border-white/25 px-5 py-7 sm:px-7">
                  <p className="lp-h max-w-sm text-3xl leading-[1.12] sm:text-4xl">
                    Every listing runs the same escrow flow. No exceptions for
                    anyone.
                  </p>
                  <div className="mt-8">
                    <SplitButton left="OPEN" right="THE APP" tone="light" onClick={onOpenApp} />
                  </div>
                </div>
                <p className="lp-mono mt-4 text-[11px] font-bold uppercase tracking-[0.18em] text-[#c9c6ba]">
                  Points · Whitelist · NFT: three categories, one flow
                </p>
                <p className="mt-2 max-w-xl text-[15px] leading-relaxed text-[#a3a091]">
                  Whatever the asset, the order never changes: deal first,
                  escrow second, delivery third, release last, decided by
                  the multisig, recorded in the deal room.
                </p>
              </div>
            </Reveal>
          </div>

          <Reveal className="mt-16">
            <TypewriterStrip />
          </Reveal>
        </div>
      </section>

      {/* ===== TOKEN POLARIS ===== */}
      <section id="token" className="relative scroll-mt-32 px-4 pb-16 sm:px-10 sm:pb-24 lg:px-20">
        <DissolveEdge invert />
        <Reveal>
          <div className="relative overflow-hidden bg-[var(--lp-panel)] px-5 py-10 text-[#fcfcfc] sm:px-10 sm:py-12">
            <div className="flex flex-col gap-8 md:flex-row md:items-center">
              <img
                src={logoUrl}
                alt="Polaris logo"
                className="h-28 w-28 shrink-0 rounded-full bg-[#fcfcfc]"
              />
              <div>
                <p className="lp-mono inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.22em] text-[#a3a091]">
                  <span className="inline-block h-2 w-2 rounded-full bg-[var(--lp-accent)]" />
                  Planned utility — coming soon
                </p>
                <h2 className="lp-h mt-3 text-3xl leading-tight sm:text-4xl">
                  The Polaris token: hold or stake it, sell with a lighter fee.
                </h2>
                <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-[#b9b6a9]">
                  Polaris OTC is preparing a token named Polaris. Under its
                  planned utility, anyone who holds or stakes the Polaris
                  token will receive a discount on the platform fee when
                  selling in the app. The details — tiers, discount size,
                  supply, and launch schedule — are not yet determined and
                  will be announced officially before the token launches. No
                  Polaris token is in circulation yet; beware of anything
                  trading under the Polaris name.
                </p>
              </div>
            </div>
          </div>
        </Reveal>
      </section>

      <FaqSection />

      <ClosingCta onOpenApp={onOpenApp} />

      {/* ===== FOOTER (cream, ASCII dissolve on its top edge) ===== */}
      <footer id="footer" ref={footerRef} className="relative px-4 pb-10 pt-12 sm:px-10 sm:pt-16 lg:px-20">
        <AsciiField progress={footerEnter} invert />
        <div className="flex items-center gap-4">
          <img src={logoUrl} alt="Polaris OTC logo" className="h-10 w-10 shrink-0 rounded-full bg-[#fcfcfc]" />
          <p className="lp-mono min-w-0 text-[11px] uppercase leading-relaxed tracking-[0.18em] text-[var(--lp-dim)]">
            Polaris OTC — an OTC marketplace for points, whitelist spots &amp; NFTs.
            <br />
            ETH / SOL payments to escrow · AI Admin verification · Multisig approval.
          </p>
          <button
            type="button"
            onClick={onOpenAdmin}
            className="lp-mono ml-auto shrink-0 text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--lp-dim)] underline underline-offset-4 transition-colors hover:text-[var(--lp-ink)]"
          >
            Admin
          </button>
        </div>
        <p
          aria-hidden="true"
          className="lp-h mt-10 select-none whitespace-nowrap text-center text-[13.5vw] leading-none text-[var(--lp-ink)] md:text-[10rem]"
        >
          POLARIS OTC
        </p>
      </footer>

      {/* scroll progress handle, like the reference's bottom bar */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-x-0 bottom-0 z-50 h-[3px] mix-blend-difference">
        <div
          className="absolute top-0 h-full w-10 bg-white"
          style={{ left: `calc(${pageP * 100}% - ${pageP * 40}px)` }}
        />
      </div>
    </div>
  );
}
