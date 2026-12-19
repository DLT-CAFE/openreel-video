// DLT Cafe: brands and recolouring. A brand's sheet (sheet/brand-sheet.json, made by
// carousel-studio from brand-doc.md) names its colours; styles are only RECOLOURED
// with them, never redesigned (carousel-studio references/brand.md).

export const BRAND_TOKENS = ["primary", "secondary", "accent", "background", "text", "text_muted"] as const;
export type BrandToken = (typeof BRAND_TOKENS)[number];

export interface BrandSheet {
  readonly brand?: string;
  readonly handle?: string;
  readonly signoff?: string;
  readonly colors?: Partial<Record<BrandToken, string>> & Record<string, string | undefined>;
  readonly type?: { readonly display?: string; readonly body?: string };
  readonly logo?: { readonly light?: string; readonly dark?: string };
  readonly rules?: readonly string[];
}

/** Display names for the ventures (folder id -> name). */
export const VENTURE_NAMES: Readonly<Record<string, string>> = {
  dltcafe: "DLT Cafe",
  goalgen: "GoalGen",
  "coagent-labs": "CoAgent Labs",
  fde: "FDE",
  introduck: "Introduck",
  prenima: "Prenima",
};

export const ventureName = (id: string): string =>
  VENTURE_NAMES[id] ?? id.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

// ---- colour maths ----

export function parseHex(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  let h = m[1]!;
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

const toHex = (rgb: readonly number[]): string =>
  "#" + rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");

function luminance([r, g, b]: readonly number[]): number {
  const f = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r!) + 0.7152 * f(g!) + 0.0722 * f(b!);
}

/** WCAG contrast ratio of two hex colours, or null when either isn't a hex colour. */
export function contrastRatio(a: string, b: string): number | null {
  const x = parseHex(a);
  const y = parseHex(b);
  if (!x || !y) return null;
  const [l1, l2] = [luminance(x), luminance(y)].sort((p, q) => q - p) as [number, number];
  return (l1 + 0.05) / (l2 + 0.05);
}

/** Text needs 4.5:1; big headlines and marks 3:1. */
export function contrastWarning(fg: string, bg: string, big = false): string | null {
  const r = contrastRatio(fg, bg);
  if (r === null) return null;
  const need = big ? 3 : 4.5;
  return r < need ? `Contrast ${r.toFixed(2)}:1 is under ${need}:1` : null;
}

/** Mix towards white (amount > 0) or black (amount < 0), 0..1. */
export function shade(hex: string, amount: number): string {
  const rgb = parseHex(hex);
  if (!rgb) return hex;
  const t = amount >= 0 ? 255 : 0;
  const k = Math.abs(amount);
  return toHex(rgb.map((c) => c + (t - c) * k));
}

// ---- static styles: role -> CSS ----

/**
 * How one style's colours map onto brand roles. Each role lists the template's CSS
 * variables ("--teal") or CSS rules with `$` for the colour (".headline{color:$}").
 * The maps live with the licensed templates (carousel-studio
 * engines/carousel/dltcafe-brand-roles.json), not in this repo.
 */
export type StyleRoleMap = Readonly<Record<string, readonly string[]>>;

/** CSS that recolours a style: `:root{--x:#..}` plus any rules. Roles without a brand colour are left alone. */
export function recolourCss(roles: StyleRoleMap, colors: Partial<Record<string, string>>, overrides: Readonly<Record<string, string>> = {}): string {
  const vars: string[] = [];
  const rules: string[] = [];
  for (const [role, targets] of Object.entries(roles)) {
    const token = overrides[role] ?? role;
    const color = colors[token];
    if (!color || !parseHex(color)) continue;
    for (const t of targets) {
      if (t.startsWith("--")) vars.push(`${t}:${color}`);
      else rules.push(t.split("$").join(color));
    }
  }
  if (!vars.length && !rules.length) return "";
  return `${vars.length ? `:root{${vars.join(";")}}` : ""}${rules.join("")}`;
}

/** Insert recolour CSS just before </head> (or at the start when there is no head). */
export function injectCss(html: string, css: string, id = "dltcafe-brand"): string {
  if (!css) return html;
  const tag = `<style id="${id}">${css}</style>`;
  const cleaned = html.replace(new RegExp(`<style id="${id}">[\\s\\S]*?</style>`), "");
  return cleaned.includes("</head>") ? cleaned.replace("</head>", `${tag}</head>`) : tag + cleaned;
}

// ---- live house style: the 8-token theme ----

export interface LiveTheme {
  readonly name: string;
  readonly about?: string;
  readonly colors: Readonly<Record<"hero" | "hero-hi" | "hero-deep" | "paper" | "accent" | "accent-hi" | "accent-deep" | "ink", string>>;
}

/** The brand as a live-carousel theme (references/brand.md): hero = primary, accent = accent, paper/ink from background/text. */
export function liveThemeFromBrand(name: string, sheet: BrandSheet): LiveTheme | null {
  const c = sheet.colors ?? {};
  const primary = c.primary && parseHex(c.primary) ? c.primary : null;
  const accent = c.accent && parseHex(c.accent) ? c.accent : null;
  if (!primary || !accent) return null;
  const bg = c.background && parseHex(c.background) ? c.background : "#fff3e0";
  const text = c.text && parseHex(c.text) ? c.text : "#0c1236";
  // Paper is the light one, ink the dark one, whichever way round the brand has them.
  const [paper, ink] = (luminance(parseHex(bg)!) >= luminance(parseHex(text)!) ? [bg, text] : [text, bg]) as [string, string];
  return {
    name,
    about: `${ventureName(name)} brand colours`,
    colors: {
      hero: primary,
      "hero-hi": shade(primary, 0.15),
      "hero-deep": shade(primary, -0.2),
      paper,
      accent,
      "accent-hi": shade(accent, 0.3),
      "accent-deep": shade(accent, -0.15),
      ink,
    },
  };
}

/** Contrast problems in a live theme: paper text on hero, ink on accent. */
export function liveThemeWarnings(theme: LiveTheme): string[] {
  const out: string[] = [];
  const a = contrastWarning(theme.colors.paper, theme.colors.hero);
  if (a) out.push(`Type on the background: ${a}`);
  const b = contrastWarning(theme.colors.ink, theme.colors.accent);
  if (b) out.push(`Dark type on the accent: ${b}`);
  return out;
}
