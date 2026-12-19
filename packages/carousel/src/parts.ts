// DLT Cafe: a slide's editable parts, as fields for the control panel and MCP.
//
// Live slides (HyperFrames HTML) mark their parts with attributes:
//   data-edit="headline"                 the part's key (unique per slide)
//   data-edit-label="Big word"           label for the field (default: from the key)
//   data-edit-kind="text|longtext|number|image|video|color"   default text
//   data-edit-attr="data-word"           the value lives in this attribute, not the text
//                                        (src for <img>/<video>, data-word for the big words)
// A slide may also carry one JSON block of timing/number parameters its script reads:
//   <script type="application/json" data-edit-params>{"hitAt": 1.5, "ballSize": 44}</script>
// and its loop length lives in data-duration (root, scene, audio) plus `const DUR = N;`.
//
// Static slides take their parts from the plan.json fields the style's template uses
// (see PLAN_FIELDS); plan-level fields (handle, tagline...) apply to every slide.

export type PartType = "text" | "longtext" | "number" | "image" | "video" | "color" | "duration" | "time" | "data";
export type PartGroup = "text" | "media" | "colour" | "timing" | "layout" | "data";

export interface SlidePart {
  readonly key: string;
  readonly label: string;
  readonly type: PartType;
  readonly group: PartGroup;
  readonly value: string | number | null;
  /** "slide": this slide only. "carousel": shared by every slide (handle, logo...). */
  readonly scope: "slide" | "carousel";
  /** Where it is stored: the slide's HTML, its params block, or plan.json. */
  readonly source: "html" | "params" | "duration" | "plan" | "plan-level";
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly options?: readonly (string | number)[];
  /** The value could not be written back safely (e.g. the element holds other markup). */
  readonly readOnly?: boolean;
}

export function labelFromKey(key: string): string {
  const s = key.replace(/^data-/, "").replace(/[_-]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const ENTITY: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&nbsp;": " " };
export const decodeHtml = (s: string): string => s.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (m) => ENTITY[m] ?? m);
export const escapeText = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const escapeAttr = (s: string): string => escapeText(s).replace(/"/g, "&quot;");

interface Located {
  key: string;
  tag: string;
  /** Index of "<" of the opening tag and just past its ">". */
  open: [number, number];
  attrs: string;
  /** Inner content range (text), when the element has a closing tag. */
  inner?: [number, number];
}

function attrOf(attrs: string, name: string): string | undefined {
  const re = new RegExp(`(?:^|\\s)${name.replace(/[-]/g, "\\-")}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i");
  const m = re.exec(attrs);
  return m ? decodeHtml(m[2] ?? m[3] ?? "") : undefined;
}

const VOID = new Set(["img", "input", "source", "br", "hr", "meta", "link"]);

/** Every element carrying data-edit, in document order. */
function locate(html: string): Located[] {
  const out: Located[] = [];
  const re = /<([a-zA-Z][a-zA-Z0-9-]*)(\s[^<>]*?\sdata-edit\s*=\s*"[^"]*"[^<>]*?|\s+data-edit\s*=\s*"[^"]*"[^<>]*?)\/?>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const tag = m[1]!.toLowerCase();
    const attrs = m[2]!;
    const key = attrOf(attrs, "data-edit");
    if (!key) continue;
    const open: [number, number] = [m.index, m.index + m[0].length];
    let inner: [number, number] | undefined;
    if (!VOID.has(tag) && !m[0].endsWith("/>")) {
      const close = html.indexOf(`</${tag}`, open[1]);
      // Leaf elements only: nested same-name tags make the range ambiguous.
      const nested = html.slice(open[1], close).search(new RegExp(`<${tag}[\\s>]`, "i"));
      if (close >= 0 && nested < 0) inner = [open[1], close];
    }
    out.push({ key, tag, open, attrs, ...(inner ? { inner } : {}) });
  }
  return out;
}

function kindOf(attrs: string, tag: string): PartType {
  const k = attrOf(attrs, "data-edit-kind");
  if (k === "text" || k === "longtext" || k === "number" || k === "image" || k === "video" || k === "color") return k;
  if (tag === "img") return "image";
  if (tag === "video") return "video";
  return "text";
}

const GROUP_OF: Record<PartType, PartGroup> = {
  text: "text", longtext: "text", number: "layout", image: "media", video: "media", color: "colour", duration: "timing", time: "timing", data: "data",
};

const PARAMS_RE = /(<script\b[^>]*\bdata-edit-params\b[^>]*>)([\s\S]*?)(<\/script>)/i;

/** Parse the data-edit-params block, or null when there is none (or it is not a JSON object). */
export function readParams(html: string): Record<string, unknown> | null {
  const m = PARAMS_RE.exec(html);
  if (!m) return null;
  try {
    const v = JSON.parse(m[2]!) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** The slide's loop length from its root data-duration, if it has one. */
export function readDuration(html: string): number | undefined {
  const m = /data-composition-id="[^"]*"[^>]*\bdata-duration="([\d.]+)"/.exec(html) ?? /\bdata-duration="([\d.]+)"/.exec(html);
  const n = m ? Number(m[1]) : NaN;
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/** Parts of a live slide (HTML). */
export function htmlParts(html: string): SlidePart[] {
  const parts: SlidePart[] = [];
  const seen = new Set<string>();
  for (const el of locate(html)) {
    if (seen.has(el.key)) continue;
    seen.add(el.key);
    const type = kindOf(el.attrs, el.tag);
    const attr = attrOf(el.attrs, "data-edit-attr") ?? (type === "image" || type === "video" ? "src" : undefined);
    let value: string | null = null;
    let readOnly = false;
    if (attr) {
      value = attrOf(el.attrs, attr) ?? "";
    } else if (el.inner) {
      const raw = html.slice(el.inner[0], el.inner[1]);
      readOnly = /<[a-zA-Z]/.test(raw);
      value = decodeHtml(raw.replace(/<[^>]*>/g, "")).trim();
    } else {
      readOnly = true;
    }
    parts.push({
      key: el.key,
      label: attrOf(el.attrs, "data-edit-label") ?? labelFromKey(el.key),
      type,
      group: GROUP_OF[type],
      value: type === "number" && value !== null && value !== "" && Number.isFinite(Number(value)) ? Number(value) : value,
      scope: attrOf(el.attrs, "data-edit-scope") === "carousel" ? "carousel" : "slide",
      source: "html",
      ...(readOnly ? { readOnly } : {}),
    });
  }
  const params = readParams(html);
  if (params) {
    for (const [key, v] of Object.entries(params)) {
      if (key.startsWith("_") || seen.has(key)) continue;
      if (typeof v !== "number" && typeof v !== "string") continue;
      const isTime = /(At|Time|Start|End|Delay|Dur(ation)?)$/i.test(key) || /^t\d*$/.test(key);
      parts.push({
        key,
        label: labelFromKey(key),
        type: typeof v === "number" ? (isTime ? "time" : "number") : "text",
        group: typeof v === "number" ? (isTime ? "timing" : "layout") : "text",
        value: v,
        scope: "slide",
        source: "params",
        ...(isTime ? { min: 0, step: 0.25 } : {}),
      });
    }
  }
  const dur = readDuration(html);
  if (dur !== undefined) {
    parts.push({ key: "duration", label: "Loop length (s)", type: "duration", group: "timing", value: dur, scope: "slide", source: "duration", options: [4, 6, 8] });
  }
  return parts;
}

/** Write one part back into a live slide's HTML. Throws on an unknown or read-only part. */
export function applyHtmlPart(html: string, key: string, value: string | number): string {
  if (key === "duration") {
    const n = Number(value);
    if (![4, 6, 8].includes(n)) throw new Error("Loop length must be 4, 6 or 8 seconds (whole 120 BPM bars)");
    return html
      .replace(/(\bdata-duration=")[\d.]+(")/g, `$1${n}$2`)
      .replace(/(\bconst\s+DUR\s*=\s*)[\d.]+/g, `$1${n}`);
  }
  const els = locate(html).filter((e) => e.key === key);
  if (els.length) {
    let out = html;
    // Apply from the end so earlier offsets stay valid (every element with this key gets the value).
    for (const el of [...els].reverse()) {
      const type = kindOf(el.attrs, el.tag);
      const attr = attrOf(el.attrs, "data-edit-attr") ?? (type === "image" || type === "video" ? "src" : undefined);
      if (attr) {
        const re = new RegExp(`(\\s${attr.replace(/-/g, "\\-")}\\s*=\\s*)("[^"]*"|'[^']*')`, "i");
        const tagText = out.slice(el.open[0], el.open[1]);
        const next = re.test(tagText)
          ? tagText.replace(re, `$1"${escapeAttr(String(value))}"`)
          : tagText.replace(/\s*\/?>$/, (end) => ` ${attr}="${escapeAttr(String(value))}"${end}`);
        out = out.slice(0, el.open[0]) + next + out.slice(el.open[1]);
      } else if (el.inner) {
        const raw = out.slice(el.inner[0], el.inner[1]);
        if (/<[a-zA-Z]/.test(raw)) throw new Error(`Part "${key}" holds other markup; edit it in the Advanced tab`);
        out = out.slice(0, el.inner[0]) + escapeText(String(value)) + out.slice(el.inner[1]);
      } else {
        throw new Error(`Part "${key}" can't be edited here`);
      }
    }
    return out;
  }
  const params = readParams(html);
  if (params && key in params) {
    const prev = params[key];
    const next = typeof prev === "number" ? Number(value) : String(value);
    if (typeof next === "number" && !Number.isFinite(next)) throw new Error(`"${key}" needs a number`);
    const json = JSON.stringify({ ...params, [key]: next });
    return html.replace(PARAMS_RE, (_m, a: string, _b: string, c: string) => `${a}${json}${c}`);
  }
  throw new Error(`No part "${key}" on this slide`);
}

// ---- Static slides (plan.json) ----

interface PlanField {
  readonly token: string;
  readonly key: string;
  readonly label: string;
  readonly type: PartType;
  readonly level?: "plan";
}

/** Template token -> plan field. A field shows on a slide only when the style's template uses its token. */
export const PLAN_FIELDS: readonly PlanField[] = [
  { token: "__HEADLINE__", key: "headline", label: "Headline", type: "text" },
  { token: "__HERO_WORD__", key: "hero_word", label: "Accent word", type: "text" },
  { token: "__KICKER__", key: "kicker", label: "Kicker", type: "text" },
  { token: "__SUBTITLE__", key: "subtitle", label: "Subtitle", type: "longtext" },
  { token: "__TOPIC_TAG__", key: "topic_tag", label: "Topic tag", type: "text" },
  { token: "__HERO_PHRASE__", key: "hero_phrase", label: "Hero phrase", type: "text" },
  { token: "__CAPTION__", key: "caption", label: "Caption", type: "longtext" },
  { token: "__CTA_PILL__", key: "cta_pill", label: "CTA button", type: "text" },
  { token: "__CTA_SOFT__", key: "cta_soft", label: "CTA soft word", type: "text" },
  { token: "__MICROCOPY__", key: "microcopy", label: "Microcopy", type: "text" },
  { token: "__META1__", key: "meta1", label: "Meta 1", type: "text" },
  { token: "__META2__", key: "meta2", label: "Meta 2", type: "text" },
  { token: "__META3__", key: "meta3", label: "Meta 3 / credit", type: "text" },
  { token: "__BADGE1__", key: "badge1", label: "Badge 1", type: "text" },
  { token: "__BADGE2__", key: "badge2", label: "Badge 2", type: "text" },
  { token: "__BADGE3__", key: "badge3", label: "Badge 3", type: "text" },
  { token: "__BG__", key: "bg_file", label: "Background image", type: "image" },
  { token: "__SUBJECT__", key: "subject_file", label: "Subject cutout", type: "image" },
  { token: "__FLORA__", key: "flora", label: "Front layer (flora)", type: "image" },
  { token: "__SEAM__", key: "seam", label: "Seam (px)", type: "number" },
  { token: "__HEADTOP__", key: "head_top", label: "Headline top (px)", type: "number" },
  { token: "__CONTENT__", key: "content", label: "Chart / numbers", type: "data" },
  { token: "__HANDLE__", key: "handle", label: "Handle", type: "text", level: "plan" },
  { token: "__TAGLINE__", key: "tagline", label: "Tagline", type: "text", level: "plan" },
  { token: "__BRAND_LABEL__", key: "brand_label", label: "Brand label", type: "text", level: "plan" },
  { token: "__LOGO__", key: "logo", label: "Logo", type: "image", level: "plan" },
];

export function templateTokens(template: string): Set<string> {
  return new Set(template.match(/__[A-Z0-9_]+__/g) ?? []);
}

/** Parts of a static slide from its plan entry. `tokens` = templateTokens(the style's template). */
export function planParts(slide: Record<string, unknown>, plan: Record<string, unknown>, tokens: ReadonlySet<string>): SlidePart[] {
  const parts: SlidePart[] = [];
  for (const f of PLAN_FIELDS) {
    if (!tokens.has(f.token)) continue;
    const raw = f.level === "plan" ? plan[f.key] : slide[f.key];
    let value: string | number | null;
    if (f.type === "data") value = raw === undefined || raw === null ? null : JSON.stringify(raw, null, 2);
    else if (f.type === "number") value = typeof raw === "number" ? raw : raw === undefined || raw === null ? null : Number(raw);
    else value = raw === undefined || raw === null ? "" : String(raw);
    parts.push({
      key: f.key,
      label: f.label,
      type: f.type,
      group: GROUP_OF[f.type],
      value,
      scope: f.level === "plan" ? "carousel" : "slide",
      source: f.level === "plan" ? "plan-level" : "plan",
    });
  }
  // Chalk and others read `lines` straight from the slide JSON.
  if (Array.isArray(slide.lines) && tokens.has("__SLIDE_JSON__")) {
    parts.push({ key: "lines", label: "Lines (one per row)", type: "longtext", group: "text", value: (slide.lines as unknown[]).join("\n"), scope: "slide", source: "plan" });
  }
  return parts;
}

/** Set one plan field, returning a new plan. `index` = the slide's plan index. */
export function applyPlanPart(plan: Record<string, unknown>, index: number, key: string, value: string | number | null): Record<string, unknown> {
  const field = PLAN_FIELDS.find((f) => f.key === key);
  const slides = Array.isArray(plan.slides) ? (plan.slides as Record<string, unknown>[]) : [];
  let next: unknown = value;
  if (key === "lines") next = String(value ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  else if (field?.type === "data") {
    if (value === null || String(value).trim() === "") next = null;
    else {
      try {
        next = JSON.parse(String(value));
      } catch {
        throw new Error("Chart / numbers must be valid JSON (see the style's content types)");
      }
    }
  } else if (field?.type === "number") {
    next = value === null || value === "" ? null : Number(value);
    if (next !== null && !Number.isFinite(next as number)) throw new Error(`${field.label} needs a number`);
  } else if (!field) {
    throw new Error(`Unknown plan field "${key}"`);
  }
  if (field?.level === "plan") return { ...plan, [key]: next };
  if (!slides.some((s) => s.index === index)) throw new Error(`No slide with index ${index} in plan.json`);
  return { ...plan, slides: slides.map((s) => (s.index === index ? { ...s, [key]: next } : s)) };
}
