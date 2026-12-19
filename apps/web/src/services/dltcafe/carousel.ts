// DLT Cafe: carousels and brands in Cafe Content. The files live on disk (carousel-studio
// runs, venture brand folders); the desktop app serves them on app://openreel/__dltcafe/carousel/,
// the browser gets them from the paired openreel-mcp hub (/carousel/k/<code>/). Both run
// the same API (packages/mcp-bridge/src/carousel/api.ts). The MCP carousel tools call
// these same functions, so what the agent changes shows up here and the other way round.
import { create } from "zustand";
import type { CarouselDoc, SlidePart, BrandSheet, LiveTheme } from "@openreel/carousel";
import { DEFAULT_HUB_PORT, useWebMcpBridge } from "./mcp-web-bridge";

const isDesktop = (): boolean => typeof window !== "undefined" && window.openreel?.platform === "desktop";

/** Base URL of the carousel API, or null when the browser tab isn't paired with the bridge. */
export function carouselBase(): string | null {
  if (isDesktop()) return "app://openreel/__dltcafe/carousel/";
  const { code, port, status } = useWebMcpBridge.getState();
  if (!code || status === "bad-code") return null;
  return `http://127.0.0.1:${port || DEFAULT_HUB_PORT}/carousel/k/${encodeURIComponent(code)}/`;
}

export class CarouselApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "CarouselApiError";
  }
}

export async function api<T = unknown>(method: string, rel: string, body?: unknown): Promise<T> {
  const base = carouselBase();
  if (!base) throw new CarouselApiError("Pair this browser with the local bridge (Settings > MCP) to work on carousels.", 0);
  let res: Response;
  try {
    res = await fetch(base + rel, {
      method,
      cache: "no-store",
      ...(body !== undefined ? { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } } : {}),
    });
  } catch {
    throw new CarouselApiError(isDesktop() ? "The app couldn't reach its carousel service." : "Couldn't reach the local OpenReel bridge. Is openreel-mcp running?", 0);
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new CarouselApiError(data.error ?? `HTTP ${res.status}`, res.status);
  return data;
}

/** URL of a file in a run folder (renders, built slides). */
export function runFileUrl(key: string, rel: string, bust?: string | number): string | null {
  const base = carouselBase();
  if (!base) return null;
  return `${base}runs/${key}/file/${rel.split("/").map(encodeURIComponent).join("/")}${bust ? `?v=${bust}` : ""}`;
}
export function skillUrl(rel: string | undefined): string | undefined {
  const base = carouselBase();
  return base && rel ? `${base}skill/${rel.split("/").map(encodeURIComponent).join("/")}` : undefined;
}
export function brandFileUrl(brand: string, rel: string): string | undefined {
  const base = carouselBase();
  return base ? `${base}brands/${brand}/file/${rel.split("/").map(encodeURIComponent).join("/")}` : undefined;
}
export function stylePreviewUrl(styleId: string, brand?: string): string | undefined {
  const base = carouselBase();
  return base ? `${base}styles/${encodeURIComponent(styleId)}/preview.html${brand ? `?brand=${brand}` : ""}` : undefined;
}
export function slidePreviewUrl(key: string, slideId: string, bust?: string | number): string | undefined {
  const base = carouselBase();
  return base ? `${base}runs/${key}/slides/${encodeURIComponent(slideId)}/preview.html${bust ? `?v=${bust}` : ""}` : undefined;
}

// ---- types the API returns ----

export interface JobView {
  readonly id: string;
  readonly kind: string;
  readonly label: string;
  readonly runKey?: string;
  readonly runDir?: string;
  readonly slideIds?: string[];
  readonly status: "running" | "done" | "failed" | "stopped";
  readonly log: string[];
  readonly startedAt: number;
  readonly endedAt?: number;
  readonly result?: { runDir?: string; doc?: CarouselDoc; rendered?: string[] };
  readonly error?: string;
}

export interface DocView {
  readonly doc: CarouselDoc;
  readonly key: string;
  readonly history: { undo: string[]; redo: string[] };
  readonly warnings: string[];
  readonly exportDir: string;
  readonly jobs: JobView[];
}

export interface PartsView {
  readonly slideId: string;
  readonly parts: SlidePart[];
  readonly palette: Array<{ token: string; hex: string }>;
  readonly colourOptions: string[];
  readonly warnings: string[];
}

export interface BrandSummary {
  readonly id: string;
  readonly name: string;
  readonly dir: string;
  readonly exists: boolean;
  readonly docFilled: boolean;
  readonly colorSource: "sheet" | "doc" | "none";
  readonly colors: Partial<Record<string, string>>;
  readonly handle?: string;
  readonly counts: Record<string, number>;
  readonly boards: string[];
  readonly carousels: number;
}
export interface CarouselEntry {
  readonly runDir: string;
  readonly name: string;
  readonly engine: "live" | "static";
  readonly hasDoc: boolean;
  readonly updated: number;
  readonly key: string;
  readonly brand?: string;
}
export interface BrandDetail extends BrandSummary {
  readonly doc: string;
  readonly sheet: BrandSheet;
  readonly files: Record<string, string[]>;
  readonly boardFiles: Record<string, string[]>;
  readonly liveTheme: LiveTheme | null;
  readonly liveThemeWarnings: string[];
  readonly carouselList: CarouselEntry[];
  readonly workspace: string;
  readonly styleRequests: Array<{ board: string; files: string[]; status: "waiting" | "in-progress" | "done" | "cancelled"; note?: string; styleId?: string; createdAt: string; updatedAt: string }>;
}
export interface CarouselStyleView {
  readonly id: string;
  readonly name: string;
  readonly engine: "static" | "live";
  readonly kind: "builtin" | "theme" | "brand";
  readonly look?: string;
  readonly bestFor?: string;
  readonly freeImages?: boolean;
  readonly preview?: string;
  readonly example?: string;
  readonly colors?: Record<string, string>;
  readonly board?: string;
  readonly recolourable?: boolean;
}

export interface CreateCarouselArgs {
  readonly brand?: string;
  readonly style: string;
  readonly topic: string;
  readonly title?: string;
  readonly slides?: number;
  readonly handle?: string;
  readonly aspect?: "4:5" | "1:1" | "9:16";
  readonly media?: string[];
  readonly render?: boolean;
}

export const listBrands = () => api<{ brands: BrandSummary[] }>("GET", "brands");
export const getBrand = (id: string) => api<BrandDetail>("GET", `brands/${id}`);
export const saveBrandDoc = (id: string, text: string) => api<BrandDetail>("PUT", `brands/${id}/doc`, { text });
export const listStyles = (brand?: string) => api<{ styles: CarouselStyleView[]; brandColors: boolean; ok: boolean; error?: string }>("GET", `styles${brand ? `?brand=${brand}` : ""}`);
export const listCarousels = (brand?: string) => api<{ carousels: CarouselEntry[] }>("GET", `carousels${brand ? `?brand=${brand}` : ""}`);
export const startCreate = (args: CreateCarouselArgs) => api<JobView>("POST", "create", args);
export const getJob = (id: string) => api<JobView>("GET", `jobs/${id}`);
export const stopJob = (id: string) => api<{ stopped: boolean }>("POST", `jobs/${id}/stop`);

/** Polls a job until it ends (or the caller stops waiting). */
export async function waitForJob(id: string, onTick?: (j: JobView) => void, everyMs = 1000): Promise<JobView> {
  for (;;) {
    const j = await getJob(id);
    onTick?.(j);
    if (j.status !== "running") return j;
    await new Promise((r) => setTimeout(r, everyMs));
  }
}

// ---- the open carousel ----

interface CarouselState {
  view: DocView | null;
  selected: string | null;
  parts: PartsView | null;
  busy: string | null;
  error: string | null;
  /** Bumped after every change so previews reload. */
  rev: number;
  activeJob: JobView | null;
  open: (dirOrKey: { dir?: string; key?: string }) => Promise<DocView | null>;
  close: () => void;
  refresh: () => Promise<void>;
  select: (id: string) => Promise<void>;
  loadParts: () => Promise<void>;
  setPart: (key: string, value: string | number | null, everywhere?: boolean) => Promise<boolean>;
  setMedia: (path: string, slot?: string) => Promise<boolean>;
  reorder: (ids: string[]) => Promise<void>;
  duplicate: (id: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
  undo: (redo?: boolean) => Promise<void>;
  patch: (patch: Record<string, unknown>) => Promise<void>;
  render: (ids?: string[]) => Promise<void>;
  exportAll: (force?: boolean) => Promise<{ dir: string; files: string[]; warnings: string[] } | null>;
  getCode: () => Promise<{ kind: string; path: string; text: string; shared: boolean } | null>;
  putCode: (text: string) => Promise<boolean>;
}

const keyOf = (s: CarouselState): string => {
  if (!s.view) throw new Error("No carousel is open");
  return s.view.key;
};

export const useCarouselStore = create<CarouselState>((set, get) => {
  const guard = async <T>(label: string, work: () => Promise<T>): Promise<T | null> => {
    set({ busy: label, error: null });
    try {
      return await work();
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) });
      return null;
    } finally {
      set({ busy: null });
    }
  };
  const take = (view: DocView): void => {
    const selected = get().selected;
    const still = view.doc.slides.some((s) => s.id === selected);
    set({ view, rev: get().rev + 1, selected: still ? selected : view.doc.slides[0]?.id ?? null });
  };
  return {
    view: null,
    selected: null,
    parts: null,
    busy: null,
    error: null,
    rev: 0,
    activeJob: null,
    open: async ({ dir, key }) =>
      guard("Opening", async () => {
        const view = dir ? await api<DocView>("POST", "runs/open", { dir }) : await api<DocView>("GET", `runs/${key}`);
        set({ view, selected: view.doc.slides[0]?.id ?? null, parts: null, rev: get().rev + 1 });
        await get().loadParts();
        return view;
      }),
    close: () => set({ view: null, selected: null, parts: null, error: null, activeJob: null }),
    refresh: async () => {
      const s = get();
      if (!s.view) return;
      try {
        take(await api<DocView>("GET", `runs/${keyOf(s)}`));
        await get().loadParts();
      } catch (error) {
        set({ error: error instanceof Error ? error.message : String(error) });
      }
    },
    select: async (id) => {
      set({ selected: id, parts: null });
      await get().loadParts();
    },
    loadParts: async () => {
      const s = get();
      if (!s.view || !s.selected) return;
      try {
        set({ parts: await api<PartsView>("GET", `runs/${keyOf(s)}/slides/${encodeURIComponent(s.selected)}/parts`) });
      } catch (error) {
        set({ parts: null, error: error instanceof Error ? error.message : String(error) });
      }
    },
    setPart: async (key, value, everywhere = false) =>
      Boolean(
        await guard("Saving", async () => {
          const s = get();
          const r = await api<DocView & { parts: PartsView; warnings: string[] }>("POST", `runs/${keyOf(s)}/slides/${encodeURIComponent(s.selected!)}/part`, { key, value, everywhere });
          take(r);
          set({ parts: r.parts });
          return true;
        }),
      ),
    setMedia: async (path, slot) =>
      Boolean(
        await guard("Placing media", async () => {
          const s = get();
          const r = await api<DocView & { parts: PartsView }>("POST", `runs/${keyOf(s)}/slides/${encodeURIComponent(s.selected!)}/media`, { path, slot });
          take(r);
          set({ parts: r.parts });
          return true;
        }),
      ),
    reorder: async (ids) => {
      await guard("Reordering", async () => take(await api<DocView>("POST", `runs/${keyOf(get())}/reorder`, { ids })));
    },
    duplicate: async (id) => {
      await guard("Copying", async () => {
        const r = await api<DocView & { newId: string }>("POST", `runs/${keyOf(get())}/slides/${encodeURIComponent(id)}/duplicate`);
        take(r);
        await get().select(r.newId);
      });
    },
    remove: async (id) => {
      await guard("Deleting", async () => {
        take(await api<DocView>("DELETE", `runs/${keyOf(get())}/slides/${encodeURIComponent(id)}`));
        await get().loadParts();
      });
    },
    undo: async (redo = false) => {
      await guard(redo ? "Redo" : "Undo", async () => {
        take(await api<DocView>("POST", `runs/${keyOf(get())}/${redo ? "redo" : "undo"}`));
        await get().loadParts();
      });
    },
    patch: async (patch) => {
      await guard("Saving", async () => take(await api<DocView>("PATCH", `runs/${keyOf(get())}`, patch)));
    },
    render: async (ids) => {
      await guard("Rendering", async () => {
        const job = await api<JobView>("POST", `runs/${keyOf(get())}/render`, ids ? { ids } : {});
        set({ activeJob: job });
        const done = await waitForJob(job.id, (j) => set({ activeJob: j }), 1500);
        set({ activeJob: done });
        if (done.status === "failed") throw new Error(done.error ?? "Render failed");
        await get().refresh();
      });
    },
    exportAll: async (force = false) => guard("Exporting", () => api<{ dir: string; files: string[]; warnings: string[] }>("POST", `runs/${keyOf(get())}/export`, { force })),
    getCode: async () => guard("Loading code", () => api<{ kind: string; path: string; text: string; shared: boolean }>("GET", `runs/${keyOf(get())}/slides/${encodeURIComponent(get().selected!)}/code`)),
    putCode: async (text) =>
      Boolean(
        await guard("Saving code", async () => {
          take(await api<DocView>("PUT", `runs/${keyOf(get())}/slides/${encodeURIComponent(get().selected!)}/code`, { text }));
          await get().loadParts();
          return true;
        }),
      ),
  };
});

/** Open a carousel run folder (or a known key) in the studio. */
export const openCarousel = (target: { dir?: string; key?: string }) => useCarouselStore.getState().open(target);
