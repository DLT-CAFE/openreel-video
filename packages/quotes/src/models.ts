// DLT Cafe: which model makes each part of a Quotes post, and the shape of the shots.
//
// A brief remembers one choice per stage. Nothing here calls a provider: generation arrives in
// Phase 3 and reads these choices. Video choices come from Acrylic's model list as read on
// 21 Dec 2026 (models that take a first frame and a reference voice track and draft at 480p or
// 720p); the other stages are the ones the actor pipeline was built and tested with.

export type Stage = "portrait" | "still" | "voice" | "take" | "check" | "lipsync" | "cutout";
export type ShotShape = "16:9" | "4:3" | "9:16";

export const STAGES: readonly Stage[] = ["portrait", "still", "voice", "take", "check", "lipsync", "cutout"];
export const SHOT_SHAPES: readonly ShotShape[] = ["16:9", "4:3", "9:16"];

export interface ModelChoice {
  readonly id: string;
  readonly label: string;
  readonly provider: "yapper" | "elevenlabs" | "local";
  /** Shapes it can make, for stages that have a shape. */
  readonly shapes?: readonly ShotShape[];
  /** List price for a 15 s take, and the resolution it's priced at. */
  readonly price15s?: { readonly credits: number; readonly at: number };
  readonly note?: string;
}

export const STAGE_INFO: Readonly<Record<Stage, { readonly title: string; readonly what: string }>> = {
  portrait: { title: "Portrait", what: "The character's still: the cover cutout and the still-cutout presenter." },
  still: { title: "Image edits", what: "Character sheet, wardrobe, and the green-screen still that starts each take (made in the take's shape)." },
  voice: { title: "Voice", what: "Reads the script in the character's voice. Its word times drive the animation." },
  take: { title: "Actor take", what: "The speaking actor on green, keyed into the bottom-left box." },
  check: { title: "Word check", what: "Transcribes the take and compares it with the script." },
  lipsync: { title: "Lip sync", what: "Locks the mouth to the approved voice when the take drifts." },
  cutout: { title: "Cutout", what: "Removes the background from stills." },
};

const ALL: readonly ShotShape[] = ["16:9", "4:3", "9:16"];

export const MODEL_CHOICES: Readonly<Record<Stage, readonly ModelChoice[]>> = {
  portrait: [{ id: "soul-2", label: "Soul 2", provider: "yapper", shapes: ["9:16"] }],
  still: [{ id: "nano-banana-3", label: "Nano Banana 3", provider: "yapper", shapes: ALL }],
  voice: [
    { id: "elevenlabs-v4-yapper", label: "ElevenLabs v4 (through Yapper)", provider: "yapper", note: "No word times: the word check supplies them." },
    { id: "elevenlabs-v4", label: "ElevenLabs v4 (direct)", provider: "elevenlabs", note: "Returns word times." },
  ],
  take: [
    { id: "seedance-2.5", label: "Seedance 2.5", provider: "yapper", shapes: ALL, price15s: { credits: 1277, at: 1080 }, note: "480p drafts cost far less (about 285 for 16 s); finish within 7 days." },
    { id: "seedance-2.6", label: "Seedance 2.6", provider: "yapper", shapes: ALL, price15s: { credits: 1360, at: 1080 }, note: "720p and up." },
    { id: "seedance-2.5-flash", label: "Seedance 2.5 Flash", provider: "yapper", shapes: ALL, price15s: { credits: 145, at: 480 }, note: "Its voices sounded synthetic in testing." },
    { id: "seedance-2.0-fast", label: "Seedance 2.0 Fast", provider: "yapper", shapes: ALL, price15s: { credits: 100, at: 480 } },
    { id: "heygen-video-1", label: "HeyGen Video", provider: "yapper", shapes: ALL, price15s: { credits: 375, at: 1080 }, note: "Shape follows the first frame." },
    { id: "wan-3.0", label: "WAN 3.0", provider: "yapper", shapes: ALL, price15s: { credits: 390, at: 1080 }, note: "Shape follows the first frame." },
    { id: "happywan", label: "HappyWan", provider: "yapper", shapes: ALL, price15s: { credits: 270, at: 1080 }, note: "Shape follows the first frame." },
    { id: "minimax-h3-max", label: "MiniMax H3 Max", provider: "yapper", shapes: ALL, price15s: { credits: 424, at: 1080 }, note: "Shape follows the first frame." },
  ],
  check: [{ id: "whisper-small.en", label: "Whisper small.en (on this Mac)", provider: "local" }],
  lipsync: [{ id: "sync-pro", label: "Sync-Pro", provider: "yapper", note: "About 110 credits for 11 s." }],
  cutout: [{ id: "rembg-isnet", label: "rembg isnet-general-use (on this Mac)", provider: "local", note: "Free; a stronger matting model is still to pick." }],
};

export interface StageModel {
  readonly model: string;
  readonly shape?: ShotShape;
}
export type StageModels = Readonly<Record<Stage, StageModel>>;

/** Takes are wide so the actor isn't cut off at the shoulders; stills and covers stay 9:16. */
export const DEFAULT_MODELS: StageModels = {
  portrait: { model: "soul-2", shape: "9:16" },
  still: { model: "nano-banana-3", shape: "16:9" },
  voice: { model: "elevenlabs-v4-yapper" },
  take: { model: "seedance-2.5", shape: "16:9" },
  check: { model: "whisper-small.en" },
  lipsync: { model: "sync-pro" },
  cutout: { model: "rembg-isnet" },
};

export const choiceFor = (stage: Stage, id: string): ModelChoice | undefined => MODEL_CHOICES[stage].find((c) => c.id === id);

/** A brief's saved choices made whole: unknown models and shapes fall back to the defaults. */
export function resolveModels(v: unknown): StageModels {
  const o = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  const out = {} as Record<Stage, StageModel>;
  for (const stage of STAGES) {
    const raw = o[stage] && typeof o[stage] === "object" ? (o[stage] as Record<string, unknown>) : {};
    const choice = typeof raw.model === "string" ? choiceFor(stage, raw.model) : undefined;
    const model = choice?.id ?? DEFAULT_MODELS[stage].model;
    const shapes = choiceFor(stage, model)?.shapes;
    const wanted = typeof raw.shape === "string" ? (raw.shape as ShotShape) : DEFAULT_MODELS[stage].shape;
    const shape = shapes ? (wanted && shapes.includes(wanted) ? wanted : shapes[0]) : undefined;
    out[stage] = shape ? { model, shape } : { model };
  }
  // The green-screen still is the take's first frame, so it is made in the take's shape.
  out.still = { ...out.still, shape: out.take.shape ?? out.still.shape };
  return out;
}

/** "16:9" for a 1280 x 720 frame; the nearest of the shot shapes. */
export function shapeOf(width: number, height: number): ShotShape {
  const r = width / height;
  const near = (s: ShotShape) => { const [a, b] = s.split(":").map(Number) as [number, number]; return Math.abs(Math.log(r / (a / b))); };
  return [...SHOT_SHAPES].sort((a, b) => near(a) - near(b))[0]!;
}
