import { useEffect, useRef } from "react";
import handPhotoUrl from "./assets/hand-photo.png";

/* The features section's ASCII hand field, rebuilt on the standard
   image-to-ASCII pipeline (the technique used by classic
   image-to-text converters), run once at runtime on the user's own
   supplied image (assets/hand-photo.png, 1968x1161: a white robot
   hand reaching in from the bottom-right toward a pink butterfly
   at the top-left, on a flat teal backdrop — only the ROBOT HAND
   becomes the silhouette; the butterfly is masked out, below):

   1. PER-CELL AVERAGE LUMINANCE. The image's subject crop (the
      robot hand's bounding box) is drawn into an offscreen canvas
      at 4x the character grid and read back with getImageData;
      each grid cell's luminance is the MEAN of its 4x4 block of
      subject pixels (a box average, never a single sampled
      pixel), each pixel reduced with the weighted luminance
      0.299R + 0.587G + 0.114B. The grid follows the mono-cell
      aspect correction (cellW/cellH = 8/14 ≈ 0.57), so each cell
      covers a square patch of the crop.
   2. AUTOMATIC CONTRAST NORMALISATION. The subject cells' own
      luminance range is stretched to 0..1 between their 5th and
      99.5th percentiles, then a gentle smoothstep separates the
      mid-tones; subject cells are floored at 0.09 so the darkest
      joint shadows stay inside the silhouette.
   3. TEAL SUBJECT MASK + BUTTERFLY EXCLUSION. The backdrop is a
      flat teal (measured (135,203,206) ± a few units everywhere),
      so a pixel is backdrop when B >= 170, G >= 165, R <= 165,
      B - R >= 40 and G - R >= 35 — a test the hand's white/grey
      shell (R ≈ G ≈ B, channel gaps <= ~8) and its dark joints
      never pass. The pink butterfly is excluded as backdrop too:
      its body/wing pink (measured R 215-255, G 124-188, B
      121-179) passes R >= 200, G >= 115, B >= 110, R - G >= 40 —
      a combination the hand's red joint accents never reach
      (their G or B stays <= ~100 at that redness) — and its
      magenta wing eye-spots (R 160-224, G 32-96, B ~96) are
      caught by a second test applied only inside the butterfly's
      measured zone (source x < 760), where no hand pixel lives.
      A grid cell is subject when at least 45% of its pixels are
      non-backdrop, and its luminance is the mean over its subject
      pixels only, so the teal can never wash the hand's tone out.
      Backdrop cells are exactly 0 and are NOT filled with glyphs:
      only the robot hand becomes the tonal silhouette, the gaps
      between the fingers stay empty panel, and subject cells are
      floored at 0.09 normalised so the darkest joint shadows
      still render as sparse dots instead of holes in the
      silhouette.
   4. DENSITY RAMP + FLOYD-STEINBERG DITHERING. Every subject
      cell's GLYPH is chosen from a density ramp
      (" .·:;+ox%#@") by that cell's normalised luminance — the
      character itself follows the tone, never a phrase stream
      and never chance — and the quantisation error is diffused
      to the neighbouring subject cells (Floyd-Steinberg 7/16,
      3/16, 5/16, 1/16), so smooth gradients render as smooth
      dot-density transitions instead of hard contour bands.
      Brightness (alpha) follows the same luminance
      (0.30 + 0.70 * n^0.8), so tone is carried by glyph density
      AND brightness together. The settled frame is a tonal hand:
      dense bright glyphs on the lit crowns, sparse dots in the
      shadowed forearm, clean gaps between the fingers.

   Placement: the field is a sticky panel in the section's right
   half (x 49.6-99.9% of the viewport, y 11-94.4%), and the
   robot-hand silhouette now fills it FULL-BLEED — the subject
   crop maps onto the panel's whole width AND height with no
   empty margin (the crop is the hand's tight bounding box, so
   the stretch stays gentle), glyphs at the reference's absolute
   metrics (8px column pitch, 14px row pitch, type ~10.7px). The
   canvas paints its own opaque panel first, so no texture
   behind the section can bleed through.

   Interaction: without any click the letters now FLOW
   continuously on their own — every present subject cell slowly
   cycles its glyph one step up and down the SAME density ramp,
   driven by a travelling phase wave across the field (plus a
   small fixed per-cell phase offset), and its brightness rides
   along with the cycled level. A cell never strays more than
   one ramp step from its settled tonal level and never drops
   out, so the flow reads as the hand's letters streaming in
   place while the silhouette and its tones stay exactly the
   photograph's — motion without randomness. A click regenerates the arrangement globally and at once:
   every changed cell scrambles in unison for ~320ms (no wave, no
   ripple) and the field settles again — a click varies only the
   dither's starting bias, so the settled frame is the same tonal
   hand with a microscopically different dot pattern, exactly as
   re-running the converter would produce. The chip that follows
   the cursor over the field is the page-wide CursorChip, keyed
   on the button's data-cursor-glyph attributes (desktop instance
   only); it is a WHITE chip reading LEARN MORE. */

/* Density ramp, sparsest to densest; index 0 is the blank. A
   cell's glyph index is its dithered luminance level. */
const RAMP = " .·:;+ox%#@";
const LEVELS = RAMP.length - 1;
/* Glyphs shown mid-scramble: the ramp itself, so even the
   transition stays inside the field's tonal language. */
const SCRAMBLE = "·:;+ox%#@";
/* The section panel colour (--lp-panel): used to clear a cell
   before its replacement glyph is drawn mid-animation. */
const PANEL = "#232323";
/* The subject crop inside the image (px): the robot hand's
   measured bounding box (673,366)-(1968,1161) of the 1968x1161
   original, with a small breathing margin — (648,336)-(1968,
   1161). The fingertips reach in at the crop's top-left and the
   forearm exits at its right and bottom edges. The butterfly
   (core (350,160)-(614,440), glow/antennae to about x 700) sits
   mostly left of the crop; the sliver of its zone inside the
   crop's top-left corner is removed by the sampler's butterfly
   exclusion, not by the crop. */
const CROP = { x: 648, y: 336, w: 1320, h: 825 };
/* Sampling grid. The row count follows from the crop aspect and
   the mono-cell aspect correction (cellW/cellH at the reference
   metrics, 8/14 ≈ 0.57): rows = cols x (cropH/cropW) x
   (cellW/cellH) ≈ 47. Each cell is the box average of a 4x4
   block of the 4x draw (SS = supersampling factor). */
const SAMPLE_COLS = 120;
const SAMPLE_ROWS = Math.round(
  SAMPLE_COLS * (CROP.h / CROP.w) * (8 / 14),
);
const SS = 4;
/* Subject mask floor on NORMALISED luminance. The teal backdrop
   (and the excluded butterfly) is masked to exactly 0 in the
   sampler and subject cells are floored at 0.09, so 0.045 cleanly
   separates the two: backdrop cells never receive a glyph, every
   subject cell does.
   WALL_LO bounded the old photograph's backdrop-gradient
   dusting; the masked backdrop has no gradient tail, so no
   dusting appears over it now. */
const MASK_FLOOR = 0.045;
const WALL_LO = 0.012;

type LumField = {
  /* Normalised luminance per sampling cell, 0..1. */
  n: Float32Array;
  cols: number;
  rows: number;
};

/* Steps 1-3 of the pipeline: teal-masked (butterfly excluded),
   box-averaged weighted luminance over each cell's subject
   pixels, then automatic contrast normalisation over the subject
   cells' percentile range with a mid-tone-separating smoothstep.
   Runs once when the image arrives; until then the field is its
   empty panel. */
function sampleField(img: HTMLImageElement): LumField {
  const cols = SAMPLE_COLS;
  const rows = SAMPLE_ROWS;
  const raw = new Float32Array(cols * rows);
  const c = document.createElement("canvas");
  c.width = cols * SS;
  c.height = rows * SS;
  const g = c.getContext("2d", { willReadFrequently: true });
  if (!g) return { n: raw, cols, rows };
  g.drawImage(img, CROP.x, CROP.y, CROP.w, CROP.h, 0, 0, c.width, c.height);
  const px = g.getImageData(0, 0, c.width, c.height).data;
  const w = c.width;
  /* Per-cell subject coverage: a pixel is backdrop when it is
     the flat teal (B >= 170, G >= 165, R <= 165, B - R >= 40,
     G - R >= 35) OR when it belongs to the butterfly — the pink
     test (R >= 200, G >= 115, B >= 110, R - G >= 40) anywhere,
     plus the magenta eye-spot test inside the butterfly's zone
     (source x < 760). Everything else is hand. A cell is subject
     at >= 45% hand coverage, and its raw luminance is the mean
     over its hand pixels only. Non-subject cells stay 0. */
  const subject = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      let sum = 0;
      let hand = 0;
      for (let by = 0; by < SS; by++) {
        const rowOff = (r * SS + by) * w;
        for (let bx = 0; bx < SS; bx++) {
          const o = (rowOff + col * SS + bx) * 4;
          const pr = px[o] ?? 0;
          const pg = px[o + 1] ?? 0;
          const pb = px[o + 2] ?? 0;
          if (pb >= 170 && pg >= 165 && pr <= 165 && pb - pr >= 40 && pg - pr >= 35)
            continue;
          if (pr >= 200 && pg >= 115 && pb >= 110 && pr - pg >= 40) continue;
          const sx = CROP.x + ((col * SS + bx) / w) * CROP.w;
          if (
            sx < 760 &&
            pr >= 150 &&
            pg <= 100 &&
            pb >= 70 &&
            pb <= 140 &&
            pr - pg >= 70 &&
            pr - pb >= 40
          )
            continue;
          hand++;
          sum += 0.299 * pr + 0.587 * pg + 0.114 * pb;
        }
      }
      const idx = r * cols + col;
      if (hand >= SS * SS * 0.45) {
        subject[idx] = 1;
        raw[idx] = sum / (hand * 255);
      }
    }
  }
  /* Percentiles over the SUBJECT cells only — the masked
     backdrop (88% of the full image) must not drag the range. */
  const subjVals: number[] = [];
  for (let i = 0; i < raw.length; i++) {
    if (subject[i]) subjVals.push(raw[i] ?? 0);
  }
  subjVals.sort((a, b) => a - b);
  const at = (p: number) =>
    subjVals[Math.min(subjVals.length - 1, Math.floor(p * subjVals.length))] ?? 0;
  const lo = at(0.05);
  const hi = Math.max(lo + 0.05, at(0.995));
  const n = new Float32Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    if (!subject[i]) continue;
    const t = Math.min(1, Math.max(0, ((raw[i] ?? 0) - lo) / (hi - lo)));
    n[i] = Math.max(0.09, t * t * (3 - 2 * t));
  }
  return { n, cols, rows };
}

/* Deterministic per-cell variation: stable between redraws, so
   the backdrop dusting never flickers, and different per
   arrangement seed, which is what makes a click's re-dither land
   microscopically differently every time. */
function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

type Geo = {
  cols: number;
  rows: number;
  cellW: number;
  cellH: number;
  font: number;
  handRows: number;
  handCols: number;
  handLeft: number;
};

/* Reference metrics, measured on the reference's own viewport
   (1919px): 8px column pitch, type at pitch/0.75 (~10.7px), row
   pitch 14px (1.31x type) — absolute screen sizes, so the grid
   is built from the panel's real width AND height at that fixed
   pitch. FULL-BLEED placement: the hand box IS the whole panel
   (handLeft = 0, handCols = every column, handRows = every
   row), and the subject crop maps onto it edge to edge — the
   robot hand spans the panel's full width and full height with
   no empty margin, the fingertips reaching in at the top-left
   and the forearm running off the right and bottom edges,
   exactly as they run off the crop. The crop is wide (1320x825)
   and the desktop panel is only slightly taller than wide, so
   the fill stretch stays gentle and the one-cell gaps between
   fingers survive. */
function geoFor(w: number, h: number): Geo {
  const cols = Math.max(44, Math.round(w / 8));
  const cellW = w / cols;
  const font = cellW / 0.75;
  const cellH = font * 1.31;
  const rows = Math.max(12, Math.round(h / cellH));
  return {
    cols,
    rows,
    cellW,
    cellH,
    font,
    handRows: rows,
    handCols: cols,
    handLeft: 0,
  };
}

/* The normalised luminance at one field cell: 0 outside the hand
   box (and everywhere until the photograph has been sampled),
   the photograph's own normalised luminance inside it. Sampling
   rounds to the NEAREST grid cell: floor sampling biases every
   window to its top-left cell, which can skip a one-cell gap
   column entirely and weld two fingers together. The sampling
   grid already holds per-cell averages, so no extra smoothing
   pass is needed — neighbouring cells hold the photograph's
   gradual field, not quantised jumps. */
function lumAt(geo: Geo, field: LumField | null, c: number, r: number): number {
  if (!field) return 0;
  if (r < 0 || r >= geo.handRows) return 0;
  if (c < geo.handLeft || c >= geo.handLeft + geo.handCols) return 0;
  const gx = Math.min(
    field.cols - 1,
    Math.max(
      0,
      Math.round((((c - geo.handLeft) / geo.handCols) * field.cols - 0.5)),
    ),
  );
  const gy = Math.min(
    field.rows - 1,
    Math.max(0, Math.round(((r / geo.handRows) * field.rows - 0.5))),
  );
  return field.n[gy * field.cols + gx] ?? 0;
}

/* Letter brightness for one subject cell, from its normalised
   luminance — the brightness half of the tonal mapping (the
   glyph's density is the other half). The floor of the subject
   starts at 0.30 so even the sparsest dither dots register, and
   the lit crown reaches full white. */
function glyphAlpha(n: number): number {
  if (n <= MASK_FLOOR) return 0;
  return Math.min(1, 0.3 + 0.7 * Math.pow(n, 0.8));
}

/* One arrangement of the field: every cell's ramp level, chosen
   by the Floyd-Steinberg pass below, plus the cell's normalised
   luminance (kept for alpha and for the backdrop dusting, which
   is a pure function of luminance and cell index). The seed only
   biases the dither's starting point by a hair — the settled
   hand is the photograph's, every time. */
type Arrangement = {
  seed: number;
  glyph: Uint8Array;
  nrm: Float32Array;
};

function buildArrangement(
  geo: Geo,
  field: LumField | null,
  seed: number,
): Arrangement {
  const count = geo.cols * geo.rows;
  const glyph = new Uint8Array(count);
  const nrm = new Float32Array(count);
  const work = new Float32Array(count);
  for (let r = 0; r < geo.rows; r++) {
    for (let c = 0; c < geo.cols; c++) {
      const idx = r * geo.cols + c;
      const v = lumAt(geo, field, c, r);
      nrm[idx] = v;
      work[idx] = v;
    }
  }
  if (field) {
    /* A hair of seeded bias so a click's re-run is a genuinely
       new dither, not the identical frame. */
    const bias = (hash(seed * 31 + 7) - 0.5) * 0.05;
    for (let i = 0; i < count; i++) {
      if ((nrm[i] ?? 0) > MASK_FLOOR) work[i] = (work[i] ?? 0) + bias;
    }
    /* Floyd-Steinberg: quantise each subject cell to the ramp,
       diffuse the error to the subject neighbours to the right
       and below. Background cells are masked out entirely —
       they receive no glyph and no error, so the backdrop can
       never fill in. */
    for (let r = 0; r < geo.rows; r++) {
      for (let c = 0; c < geo.cols; c++) {
        const idx = r * geo.cols + c;
        if ((nrm[idx] ?? 0) <= MASK_FLOOR) continue;
        const v = Math.min(1, Math.max(0, work[idx] ?? 0));
        const lv = Math.round(v * LEVELS);
        glyph[idx] = lv;
        const err = v - lv / LEVELS;
        if (err === 0) continue;
        const spread = (cc: number, rr: number, wgt: number) => {
          if (cc < 0 || cc >= geo.cols || rr >= geo.rows) return;
          const j = rr * geo.cols + cc;
          if ((nrm[j] ?? 0) > MASK_FLOOR) work[j] = (work[j] ?? 0) + err * wgt;
        };
        spread(c + 1, r, 7 / 16);
        spread(c - 1, r + 1, 3 / 16);
        spread(c, r + 1, 5 / 16);
        spread(c + 1, r + 1, 1 / 16);
      }
    }
  }
  return { seed, glyph, nrm };
}

function charAt(arr: Arrangement, idx: number): string {
  return RAMP[arr.glyph[idx] ?? 0] ?? " ";
}

/* The backdrop dusting: a cell in the gradient's tail (between
   true black and the subject floor) MAY carry a single faintest
   dot — a fixed, seeded pick, so it never flickers and never
   reads as text. */
function dustAt(arr: Arrangement, idx: number): boolean {
  const n = arr.nrm[idx] ?? 0;
  return n > WALL_LO && n <= MASK_FLOOR && hash(idx * 17 + 3) < 0.4;
}

type Anim = {
  start: number;
  duration: number;
  seed: number;
  from: Arrangement;
};

export function AsciiHandField({ chip = false }: { chip?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stRef = useRef<{
    arr: Arrangement | null;
    anim: Anim | null;
    raf: number;
    prevBase: HTMLCanvasElement | null;
    nextBase: HTMLCanvasElement | null;
    geo: Geo | null;
    w: number;
    h: number;
    assembled: boolean;
    startAnim: ((duration: number) => void) | null;
    prevArrangement: Arrangement | null;
    lastGeoKey: string;
    tick: number;
    visible: boolean;
    lumField: LumField | null;
  }>({
    arr: null,
    anim: null,
    raf: 0,
    prevBase: null,
    nextBase: null,
    geo: null,
    w: 0,
    h: 0,
    assembled: false,
    startAnim: null,
    lumField: null,
    prevArrangement: null,
    lastGeoKey: "",
    tick: 0,
    visible: false,
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const st = stRef.current;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const renderBase = (arr: Arrangement): HTMLCanvasElement => {
      const base = document.createElement("canvas");
      base.width = canvas.width;
      base.height = canvas.height;
      const b = base.getContext("2d");
      const geo = st.geo;
      if (!b || !geo) return base;
      b.scale(canvas.width / st.w, canvas.height / st.h);
      /* Opaque panel first: the field is ONE image, so the
         section's looser ASCII texture behind the panel must not
         bleed through as a second, misaligned grid. */
      b.globalAlpha = 1;
      b.fillStyle = PANEL;
      b.fillRect(0, 0, st.w, st.h);
      b.font = `${geo.font}px 'Space Mono', ui-monospace, monospace`;
      b.textAlign = "center";
      b.textBaseline = "middle";
      b.fillStyle = "#fcfcfc";
      const count = geo.cols * geo.rows;
      for (let idx = 0; idx < count; idx++) {
        const r = Math.floor(idx / geo.cols);
        const c = idx - r * geo.cols;
        const x = (c + 0.5) * geo.cellW;
        const y = (r + 0.5) * geo.cellH;
        if ((arr.glyph[idx] ?? 0) > 0) {
          b.globalAlpha = glyphAlpha(arr.nrm[idx] ?? 0);
          b.fillText(charAt(arr, idx), x, y);
        } else if (dustAt(arr, idx)) {
          b.globalAlpha = 0.05;
          b.fillText("·", x, y);
        }
      }
      b.globalAlpha = 1;
      return base;
    };

    const blit = (base: HTMLCanvasElement | null) => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (base) ctx.drawImage(base, 0, 0);
    };

    /* One idle-flow tick: the letters keep moving on their own,
       no click needed. Each tick redraws a rotating slice of the
       PRESENT subject cells (every cell is revisited every
       FLOW_STRIDE ticks, scattered across the whole field so the
       motion is everywhere at once). A cell's glyph for this
       moment comes from a travelling phase wave —
       phase = FLOW_SPEED * t - (0.30c + 0.22r) + a small fixed
       per-cell offset — quantised to an offset of -1, 0 or +1
       ramp steps around the cell's SETTLED level, clamped so a
       present cell never blanks out and never exceeds the ramp.
       Because the offset is at most one step on the same density
       ramp that the luminance chose, the flow can shimmer and
       stream but can never scramble: dense crowns keep cycling
       among the dense glyphs, shadow cells among the sparse
       ones, and the hand's silhouette and tones stay the
       photograph's. Brightness follows the cycled level (via a
       luminance nudged by the same offset), so glyph density
       and alpha keep agreeing, as they do in the settled frame.
       Runs only while on screen; skipped while a regeneration
       runs, in a hidden tab, and for reduced motion.
       The tick also carries the regeneration's wall-clock
       deadline: the scramble is timed from performance.now(),
       never from the rAF timestamp, and if frames are starved
       past the deadline (a throttled or occluded webview can
       pause rAF for seconds — on the user's screen the field
       then sits in scramble gibberish long after it should have
       settled) the tick finishes the swap itself. Timers keep
       running in exactly the states that starve rAF, so the
       settled field is guaranteed within ~250ms of its deadline
       whenever the page is alive at all. */
    const FLOW_STRIDE = 5;
    const flowTick = () => {
      if (st.anim && performance.now() - st.anim.start > st.anim.duration + 250) {
        st.anim = null;
        st.prevBase = st.nextBase;
        blit(st.prevBase);
      }
      if (reduced || st.anim || !st.visible || document.hidden) return;
      const geo = st.geo;
      const arr = st.arr;
      if (!geo || !arr) return;
      st.tick++;
      const count = geo.cols * geo.rows;
      const t = performance.now() / 1000;
      const dpr = canvas.width / st.w;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.font = `${geo.font}px 'Space Mono', ui-monospace, monospace`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = PANEL;
      for (let idx = st.tick % FLOW_STRIDE; idx < count; idx += FLOW_STRIDE) {
        const base = arr.glyph[idx] ?? 0;
        if (base === 0) continue;
        const r = Math.floor(idx / geo.cols);
        const c = idx - r * geo.cols;
        const phase =
          t * 1.7 - (c * 0.3 + r * 0.22) + hash(idx * 7 + 11) * 1.2;
        const off = Math.round(Math.sin(phase));
        const lv = Math.min(LEVELS, Math.max(1, base + off));
        const v = arr.nrm[idx] ?? 0;
        const vEff = Math.min(1, Math.max(0, v + (lv - base) * 0.09));
        const breathe = 0.94 + 0.06 * Math.sin(phase + 1.3);
        ctx.globalAlpha = 1;
        ctx.fillRect(c * geo.cellW, r * geo.cellH, geo.cellW + 0.5, geo.cellH + 0.5);
        ctx.fillStyle = "#fcfcfc";
        ctx.globalAlpha = Math.min(1, glyphAlpha(vEff) * breathe);
        ctx.fillText(RAMP[lv] ?? " ", (c + 0.5) * geo.cellW, (r + 0.5) * geo.cellH);
        ctx.fillStyle = PANEL;
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
    };
    const flowId = window.setInterval(flowTick, 110);

    /* One regeneration frame: the previous arrangement underneath,
       and EVERY cell whose glyph changes between the two
       arrangements redrawn scrambling — all at once, uniformly
       across the whole field, exactly like the reference's click:
       no wave, no ripple from any point. When the brief scramble
       window ends the new arrangement blits in whole. Elapsed
       time is read from performance.now() directly: the rAF
       timestamp is a frame clock that can lag or crawl under
       throttling, and the scramble must end on wall time, not
       frame count. */
    const drawFrame = (): boolean => {
      const anim = st.anim;
      const geo = st.geo;
      const arr = st.arr;
      if (!anim || !geo || !arr) return true;
      const nowMs = performance.now();
      const elapsed = nowMs - anim.start;
      if (elapsed >= anim.duration) return true;
      const dpr = canvas.width / st.w;
      blit(st.prevBase);
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.font = `${geo.font}px 'Space Mono', ui-monospace, monospace`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const count = geo.cols * geo.rows;
      const step = Math.floor(nowMs / 50);
      for (let idx = 0; idx < count; idx++) {
        const was = anim.from.glyph[idx] ?? 0;
        const is = arr.glyph[idx] ?? 0;
        if (was === is) continue;
        const r = Math.floor(idx / geo.cols);
        const c = idx - r * geo.cols;
        ctx.fillStyle = PANEL;
        ctx.fillRect(c * geo.cellW, r * geo.cellH, geo.cellW + 0.5, geo.cellH + 0.5);
        if (was === 0 && is === 0) continue;
        const v = Math.max(arr.nrm[idx] ?? 0, anim.from.nrm[idx] ?? 0);
        ctx.fillStyle = "#fcfcfc";
        ctx.globalAlpha = Math.max(glyphAlpha(v), 0.12);
        const pick = Math.floor(hash(idx + anim.seed + step) * SCRAMBLE.length);
        ctx.fillText(
          SCRAMBLE[pick % SCRAMBLE.length] ?? "·",
          (c + 0.5) * geo.cellW,
          (r + 0.5) * geo.cellH,
        );
      }
      ctx.restore();
      ctx.globalAlpha = 1;
      return false;
    };

    const loop = () => {
      st.raf = 0;
      if (!st.anim) return;
      if (drawFrame()) {
        st.anim = null;
        st.prevBase = st.nextBase;
        blit(st.prevBase);
        return;
      }
      st.raf = requestAnimationFrame(loop);
    };
    const kick = () => {
      if (!st.raf) st.raf = requestAnimationFrame(loop);
    };

    /* Regenerate globally: st.arr must already hold the new
       arrangement and st.prevArrangement the one on screen. With
       reduced motion the swap is instant; otherwise a short
       uniform scramble covers the whole field at once. */
    const startAnim = (duration: number) => {
      if (!st.arr || !st.geo) return;
      st.nextBase = renderBase(st.arr);
      if (reduced) {
        st.anim = null;
        st.prevBase = st.nextBase;
        blit(st.prevBase);
        return;
      }
      st.anim = {
        start: performance.now(),
        duration,
        seed: Math.floor(Math.random() * 100000),
        from: st.prevArrangement ?? st.arr,
      };
      kick();
    };
    st.startAnim = startAnim;

    const resize = () => {
      const w = canvas.clientWidth;
      if (!w) return;
      /* The canvas fills its wrapper (the sticky right-half panel
         on desktop, a fixed-height block in flow on smaller
         screens), so the field's height is the wrapper's height;
         the aspect-driven fallback only covers the first layout
         pass before the wrapper has a height. */
      const h = canvas.clientHeight || Math.round(w * 0.75);
      const geo = geoFor(w, h);
      st.geo = geo;
      st.w = w;
      st.h = h;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      const geoKey = `${geo.cols}x${geo.rows}`;
      if (!st.arr) {
        st.arr = buildArrangement(geo, st.lumField, 1);
      } else if (st.lastGeoKey !== geoKey) {
        // Same seed: the dither is deterministic, so a resize
        // re-picks the identical glyphs on the new grid.
        st.arr = buildArrangement(geo, st.lumField, st.arr.seed);
      }
      st.lastGeoKey = geoKey;
      st.prevBase = renderBase(st.arr);
      if (st.anim) st.nextBase = renderBase(st.arr);
      blit(st.prevBase);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    /* The photograph loads async (it is a bundled asset, so this
       is normally a beat after first paint): until it arrives the
       field is its empty panel alone. On arrival, sample it
       through the pipeline, rebuild the CURRENT arrangement
       against the luminance field with the same seed
       (deterministic — the same dither, now shaded), and repaint.
       If the assemble has not run yet it picks the field up when
       it fires; if it already ran, the hand simply fades in with
       this repaint — no second scramble. */
    let imgCancelled = false;
    const img = new Image();
    const onImg = () => {
      if (imgCancelled) return;
      st.lumField = sampleField(img);
      if (!st.geo || !st.arr) return;
      st.arr = buildArrangement(st.geo, st.lumField, st.arr.seed);
      st.prevBase = renderBase(st.arr);
      if (st.anim) st.nextBase = renderBase(st.arr);
      if (!st.anim) blit(st.prevBase);
    };
    img.onload = onImg;
    img.src = handPhotoUrl;
    if (img.complete && img.naturalWidth > 0) onImg();

    /* First time the field scrolls into view, the hand assembles:
       the same global regeneration as the click, run from an
       empty field over a slightly longer scramble — the whole
       field at once, never a wave from a point. */
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting && !st.assembled && st.geo && st.arr) {
            st.assembled = true;
            const blank = document.createElement("canvas");
            blank.width = canvas.width;
            blank.height = canvas.height;
            const bb = blank.getContext("2d");
            if (bb) {
              bb.fillStyle = PANEL;
              bb.fillRect(0, 0, blank.width, blank.height);
            }
            st.prevBase = blank;
            const geo = st.geo;
            st.prevArrangement = {
              seed: -1,
              glyph: new Uint8Array(geo.cols * geo.rows),
              nrm: st.arr.nrm,
            };
            st.arr = buildArrangement(
              geo,
              st.lumField,
              Math.floor(Math.random() * 100000),
            );
            startAnim(700);
          }
        }
      },
      { threshold: 0.25 },
    );
    io.observe(canvas);

    /* The idle flow runs only while the field is on screen
       (with a small margin, so it is already alive when scrolled
       into view); off screen the interval tick is a no-op check. */
    const vio = new IntersectionObserver(
      (entries) => {
        for (const e of entries) st.visible = e.isIntersecting;
      },
      { rootMargin: "15% 0px" },
    );
    vio.observe(canvas);

    /* Space Mono arrives over the network; redraw once it is ready
       so the glyphs sit in the real face, not the fallback. */
    let fontCancelled = false;
    if (document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (fontCancelled || !st.arr) return;
        st.prevBase = renderBase(st.arr);
        if (!st.anim) blit(st.prevBase);
      });
    }

    return () => {
      fontCancelled = true;
      imgCancelled = true;
      window.clearInterval(flowId);
      io.disconnect();
      vio.disconnect();
      ro.disconnect();
      if (st.raf) cancelAnimationFrame(st.raf);
      st.raf = 0;
    };
  }, []);

  const onClick = () => {
    const st = stRef.current;
    if (!st.startAnim || !st.geo || !st.arr) return;
    st.prevArrangement = st.arr;
    st.arr = buildArrangement(
      st.geo,
      st.lumField,
      Math.floor(Math.random() * 100000),
    );
    st.startAnim(320);
  };

  return (
    <button
      type="button"
      {...(chip
        ? {
            "data-cursor-glyph": "true",
            "data-cursor": "Learn More",
          }
        : {})}
      aria-label="Rearrange the ASCII hand artwork"
      onClick={onClick}
      className="block h-full min-h-0 w-full cursor-pointer text-left"
    >
      <canvas ref={canvasRef} aria-hidden="true" className="block h-full w-full" />
    </button>
  );
}
