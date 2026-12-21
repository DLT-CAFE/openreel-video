// DLT Cafe: what a Quotes script needs before anything is made from it: its words, the cover
// headline (the first sentence), the spoken form of words a voice may misread, the headline
// scenes Word Build V3 animates, reading-pace timing, and the checks run across a batch.

export const READING_WPS = 2.6;
/**
 * Without a voice track each headline word gets this long before the next one starts: the pace of
 * the hand-timed reference (word_build_v3.py, 0.35-0.39 s a word), just under the 0.43 s entrance,
 * so one word has nearly settled before the next arrives instead of several moving at once.
 */
export const BUILD_WORD_SECONDS = 0.38;

/** Words as shown, punctuation kept on the word ("3am.", "Rent."). Curly quotes kept. */
export function wordsOf(text: string): string[] {
  return text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
}

/** Sentences, split after . ! ? (and an optional closing quote), keeping their punctuation. */
export function sentencesOf(text: string): string[] {
  const t = text.replace(/\s+/g, " ").trim();
  if (!t) return [];
  const out: string[] = [];
  let cur = "";
  for (const w of wordsOf(t)) {
    cur = cur ? `${cur} ${w}` : w;
    if (/[.!?…]["'”’)]*$/.test(w) && !/^(Mr|Mrs|Ms|Dr|St|vs|etc)\.$/i.test(w)) {
      out.push(cur);
      cur = "";
    }
  }
  if (cur) out.push(cur);
  return out;
}

/** The cover headline and the rest of the script. */
export function splitHook(script: string): { hook: string; body: string } {
  const s = sentencesOf(script);
  return { hook: s[0] ?? "", body: s.slice(1).join(" ") };
}

// ---- spoken forms ----

const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

/** English words for 0..999,999 (UK "and"). Years 1100-2099 are read as two pairs ("twenty twenty-seven"). */
export function numberWords(n: number, asYear = false): string {
  if (!Number.isInteger(n) || n < 0 || n > 999_999) return String(n);
  if (asYear && n >= 1100 && n <= 2099 && n % 100 !== 0 && !(n >= 2000 && n <= 2009)) return `${numberWords(Math.floor(n / 100))} ${n % 100 < 10 ? `oh ${ONES[n % 100]}` : numberWords(n % 100)}`;
  if (n < 20) return ONES[n]!;
  if (n < 100) return TENS[Math.floor(n / 10)]! + (n % 10 ? `-${ONES[n % 10]}` : "");
  if (n < 1000) return `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` and ${numberWords(n % 100)}` : ""}`;
  const th = Math.floor(n / 1000);
  const rest = n % 1000;
  return `${numberWords(th)} thousand${rest ? (rest < 100 ? " and " : " ") + numberWords(rest) : ""}`;
}

const ABBREV: Readonly<Record<string, string>> = { "&": "and", "+": "plus", "=": "equals", "@": "at", "Dr.": "Doctor", "Mr.": "Mister", "Mrs.": "Missus", "St.": "Saint", "vs": "versus", "vs.": "versus", "etc.": "et cetera", "e.g.": "for example", "i.e.": "that is", "approx.": "approximately" };

/**
 * The spoken form of one display word, or null when the voice can read it as written.
 * Punctuation around the word is dropped from the spoken form.
 */
export function spokenFormOf(word: string): string | null {
  if (ABBREV[word]) return ABBREV[word]!;
  const m = /^([("“‘']*)(.*?)([.,!?;:…"”’')]*)$/.exec(word);
  const core = m ? m[2]! : word;
  if (!core) return null;
  if (ABBREV[core]) return ABBREV[core]!;
  let x: RegExpExecArray | null;
  if ((x = /^([£$€])(\d{1,3}(?:,\d{3})*|\d+)(?:\.(\d{2}))?([kKmM]?)$/.exec(core))) {
    const n = Number(x[2]!.replace(/,/g, ""));
    const scale = x[4] ? (x[4].toLowerCase() === "k" ? " thousand" : " million") : "";
    const one = n === 1 && !scale;
    const unit = x[1] === "£" ? (one ? "pound" : "pounds") : x[1] === "$" ? (one ? "dollar" : "dollars") : one ? "euro" : "euros";
    const pence = x[3] && Number(x[3]) ? ` ${numberWords(Number(x[3]))}` : "";
    return `${numberWords(n)}${scale} ${unit}${pence}`;
  }
  if ((x = /^(\d{1,2})(?::(\d{2}))?\s?(am|pm|a\.m\.|p\.m\.)$/i.exec(core))) {
    const h = Number(x[1]);
    const min = x[2] ? Number(x[2]) : 0;
    const ap = x[3]!.toLowerCase().startsWith("a") ? "a.m." : "p.m.";
    return `${numberWords(h)}${min ? ` ${min < 10 ? `oh ${numberWords(min)}` : numberWords(min)}` : ""} ${ap}`;
  }
  if ((x = /^(\d+(?:\.\d+)?)%$/.exec(core))) {
    const [a, b] = x[1]!.split(".");
    return `${numberWords(Number(a))}${b ? ` point ${[...b].map((d) => ONES[Number(d)]).join(" ")}` : ""} percent`;
  }
  if ((x = /^(\d+)(st|nd|rd|th)$/i.exec(core))) {
    const n = Number(x[1]);
    const ord: Record<number, string> = { 1: "first", 2: "second", 3: "third", 5: "fifth", 8: "eighth", 9: "ninth", 12: "twelfth" };
    if (ord[n]) return ord[n]!;
    const w = numberWords(n);
    return w.endsWith("y") ? `${w.slice(0, -1)}ieth` : `${w}th`;
  }
  if ((x = /^(\d{1,3}(?:,\d{3})+|\d+)(s?)$/.exec(core))) {
    const n = Number(x[1]!.replace(/,/g, ""));
    const words = numberWords(n, x[1]!.length === 4 && !x[1]!.includes(","));
    return x[2] ? (words.endsWith("y") ? `${words.slice(0, -1)}ies` : `${words}s`) : words;
  }
  if (/[0-9£$€%&@#/\\]/.test(core)) return core; // still has symbols: flagged, spoken as written until someone sets it
  if (/^[A-Z]{2,5}s?$/.test(core) && !["I", "OK", "UK", "TV"].includes(core)) return [...core.replace(/s$/, "")].join(" ") + (core.endsWith("s") ? "s" : "");
  return null;
}

export interface SpeakFlag {
  readonly index: number;
  readonly word: string;
  readonly spoken: string;
  /** True when no safe spoken form was found: a person has to write one. */
  readonly needsInput: boolean;
}

/** Words a voice may misread, with the spoken form to store beside the display form. */
const coreOf = (w: string): string => w.replace(/^[("“‘']+|[.,!?;:…"”’')]+$/g, "");

export function speakability(script: string, overrides: Readonly<Record<string, string>> = {}): SpeakFlag[] {
  const flags: SpeakFlag[] = [];
  wordsOf(script).forEach((raw, index) => {
    // Keyed by the word without surrounding punctuation, so "3am," and "3am" share one spoken form.
    const word = coreOf(raw);
    if (overrides[word] || overrides[raw]) return;
    const spoken = spokenFormOf(raw);
    if (spoken === null) return;
    flags.push({ index, word, spoken, needsInput: spoken === word && /[0-9£$€%&@#/\\]/.test(word) });
  });
  return flags;
}

/** The whole script as the voice should read it. */
export function spokenScript(script: string, overrides: Readonly<Record<string, string>> = {}): string {
  return wordsOf(script)
    .map((w) => {
      const tail = /[.,!?;:…]+$/.exec(w)?.[0] ?? "";
      const own = overrides[coreOf(w)];
      if (own) return own + tail;
      if (overrides[w]) return overrides[w];
      const s = spokenFormOf(w);
      if (s === null) return w;
      return s.endsWith(".") && tail.startsWith(".") ? s + tail.slice(1) : s + tail;
    })
    .join(" ");
}

// ---- headline scenes ----

export interface SceneOptions {
  /** Characters per headline line before it wraps (V3 shows 1-3 words per line). */
  readonly maxLineChars: number;
  readonly maxLines: number;
  /** Words in one scene at most (the reference never shows more than five). */
  readonly maxWords?: number;
}
export const DEFAULT_SCENE_OPTIONS: SceneOptions = { maxLineChars: 13, maxLines: 2, maxWords: 5 };

const endsSentence = (w: string): boolean => /[.!?…]["'”’)]*$/.test(w);
const endsClause = (w: string): boolean => /[,;:—–]["'”’)]*$/.test(w);

/**
 * Break a script into V3 headline scenes, "line one|line two". A sentence end closes the scene,
 * a comma closes a line, lines hold about `maxLineChars` characters. Every word appears once, in order.
 */
export function scenesFor(script: string, o: SceneOptions = DEFAULT_SCENE_OPTIONS): string[] {
  const scenes: string[] = [];
  let lines: string[] = [];
  let line: string[] = [];
  const closeLine = () => {
    if (line.length) lines.push(line.join(" "));
    line = [];
  };
  const closeScene = () => {
    closeLine();
    if (lines.length) scenes.push(lines.join("|"));
    lines = [];
  };
  const inScene = () => lines.reduce((n, l) => n + l.split(" ").length, 0) + line.length;
  for (const w of wordsOf(script)) {
    if (o.maxWords && inScene() >= o.maxWords) closeScene();
    const len = [...line, w].join(" ").length;
    if (line.length && len > o.maxLineChars) {
      closeLine();
      if (lines.length >= o.maxLines) closeScene();
    }
    line.push(w);
    if (endsSentence(w)) closeScene();
    else if (endsClause(w)) {
      closeLine();
      if (lines.length >= o.maxLines) closeScene();
    }
  }
  closeScene();
  return scenes;
}

/** All words of a scene list, in order (the scenes' words must match the script's). */
export const sceneWords = (scenes: readonly string[]): string[] => scenes.flatMap((s) => wordsOf(s.replace(/\|/g, " ")));

export function scenesMatchScript(scenes: readonly string[], script: string): boolean {
  return sceneWords(scenes).join(" ") === wordsOf(script).join(" ");
}

/**
 * Seconds per scene when there's no voice to follow: a word every 0.38 s, at least
 * 1.1 s a scene, a little longer at sentence ends, the last scene held. With `fitTo` (an actor clip or voice track) the whole is scaled to it.
 */
export function readingTiming(scenes: readonly string[], opts: { wps?: number; fitTo?: number } = {}): number[] {
  // A word every BUILD_WORD_SECONDS plus the 0.53 s settle at the scene's end; `wps` overrides it.
  const per = opts.wps ? 1 / opts.wps : BUILD_WORD_SECONDS;
  const out = scenes.map((s, i) => {
    const words = wordsOf(s.replace(/\|/g, " "));
    const last = words[words.length - 1] ?? "";
    // A one-word scene still holds 1.1 s ("Rent." in the Money and Dreams reference).
    let t = Math.max(1.1, 0.53 + words.length * per) + (endsSentence(last) ? 0.1 : endsClause(last) ? 0.05 : 0);
    if (i === scenes.length - 1) t += 0.8; // hold the last scene
    return Math.round(t * 100) / 100;
  });
  if (opts.fitTo && opts.fitTo > 0) {
    const total = out.reduce((a, b) => a + b, 0);
    const k = opts.fitTo / total;
    return out.map((t) => Math.round(t * k * 100) / 100);
  }
  return out;
}

export const totalSeconds = (timing: readonly number[]): number => Math.round(timing.reduce((a, b) => a + b, 0) * 100) / 100;

// ---- checks across a batch ----

export interface ScriptWarning {
  readonly itemId: string;
  readonly kind: "length" | "opening" | "ending" | "speak" | "required" | "excluded" | "empty" | "hook";
  readonly message: string;
}

const norm = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}\s']/gu, " ").replace(/\s+/g, " ").trim();
function jaccard(a: string, b: string): number {
  const A = new Set(norm(a).split(" ").filter((w) => w.length > 2));
  const B = new Set(norm(b).split(" ").filter((w) => w.length > 2));
  if (!A.size || !B.size) return 0;
  let both = 0;
  for (const w of A) if (B.has(w)) both++;
  return both / (A.size + B.size - both);
}

export interface CheckInput {
  readonly id: string;
  readonly script: string;
  readonly spoken?: Readonly<Record<string, string>>;
  readonly pairId?: string;
}

export function checkScripts(items: readonly CheckInput[], rules: { minWords: number; maxWords: number; requiredPhrases?: readonly string[]; exclusions?: readonly string[]; maxHookChars?: number }): ScriptWarning[] {
  const out: ScriptWarning[] = [];
  const openings = new Map<string, string>();
  const endings: Array<{ id: string; text: string; pairId?: string }> = [];
  for (const it of items) {
    const words = wordsOf(it.script);
    if (!words.length) {
      out.push({ itemId: it.id, kind: "empty", message: "No script yet" });
      continue;
    }
    if (words.length < rules.minWords || words.length > rules.maxWords) out.push({ itemId: it.id, kind: "length", message: `${words.length} words (aim for ${rules.minWords}-${rules.maxWords})` });
    const { hook } = splitHook(it.script);
    if (rules.maxHookChars && hook.length > rules.maxHookChars) out.push({ itemId: it.id, kind: "hook", message: `The hook is ${hook.length} characters: it won't fit the headline at the minimum size. Shorten it to ${rules.maxHookChars} or fewer.` });
    const open = norm(words.slice(0, 3).join(" "));
    const prev = openings.get(open);
    if (prev && !isPair(items, prev, it)) out.push({ itemId: it.id, kind: "opening", message: `Opens like ${prev} ("${words.slice(0, 3).join(" ")}…")` });
    else if (!prev) openings.set(open, it.id);
    const s = sentencesOf(it.script);
    const end = s[s.length - 1] ?? "";
    const twin = endings.find((e) => jaccard(e.text, end) >= 0.6 && !(e.pairId && e.pairId === it.pairId));
    if (twin) out.push({ itemId: it.id, kind: "ending", message: `Ends almost like ${twin.id}` });
    endings.push({ id: it.id, text: end, ...(it.pairId ? { pairId: it.pairId } : {}) });
    for (const f of speakability(it.script, it.spoken ?? {})) out.push({ itemId: it.id, kind: "speak", message: f.needsInput ? `"${f.word}" may be misread: write how it should be said` : `"${f.word}" will be read as "${f.spoken}"` });
    const low = norm(it.script);
    for (const p of rules.requiredPhrases ?? []) if (!low.includes(norm(p))) out.push({ itemId: it.id, kind: "required", message: `Missing the required phrase "${p}"` });
    for (const p of rules.exclusions ?? []) if (norm(p) && low.includes(norm(p))) out.push({ itemId: it.id, kind: "excluded", message: `Uses the excluded "${p}"` });
  }
  return out;
}

const isPair = (items: readonly CheckInput[], a: string, b: CheckInput): boolean => {
  const x = items.find((i) => i.id === a);
  return Boolean(x?.pairId && x.pairId === b.pairId);
};

/** Pasted scripts: one per paragraph (blank line), or one per line when there are no blank lines. */
export function splitPastedScripts(text: string): string[] {
  const t = text.replace(/\r\n?/g, "\n").trim();
  if (!t) return [];
  const blocks = /\n\s*\n/.test(t) ? t.split(/\n\s*\n/) : t.split("\n");
  return blocks.map((b) => b.replace(/^\s*(?:\d+[.)]|[-*•])\s+/, "").replace(/\s+/g, " ").trim()).filter(Boolean);
}

/** SRT for a timed script: one cue per scene. */
export function srtFor(scenes: readonly string[], timing: readonly number[]): string {
  const ts = (s: number) => {
    const ms = Math.round(s * 1000);
    const p = (n: number, w = 2) => String(n).padStart(w, "0");
    return `${p(Math.floor(ms / 3_600_000))}:${p(Math.floor(ms / 60_000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
  };
  let t = 0;
  return scenes
    .map((s, i) => {
      const start = t;
      t += timing[i] ?? 1.5;
      return `${i + 1}\n${ts(start)} --> ${ts(t)}\n${s.replace(/\|/g, " ")}\n`;
    })
    .join("\n");
}
