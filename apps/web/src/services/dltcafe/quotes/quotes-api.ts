// DLT Cafe: Quotes batches in Cafe Content. Batch folders, the character library and exports live
// on disk; the desktop app serves them on app://openreel/__dltcafe/quotes/, the browser gets them
// from the paired openreel-mcp hub (/quotes/k/<code>/). Both run packages/mcp-bridge/src/quotes/api.ts.
import { create } from "zustand";
import type { Brief, BatchUi, Plan, QuoteBatch, QuoteItem, ScriptWarning } from "@openreel/quotes";
import { DEFAULT_HUB_PORT, useWebMcpBridge } from "../mcp-web-bridge";

const isDesktop = (): boolean => typeof window !== "undefined" && window.openreel?.platform === "desktop";

export function quotesBase(): string | null {
  if (isDesktop()) return "app://openreel/__dltcafe/quotes/";
  const { code, port, status } = useWebMcpBridge.getState();
  if (!code || status === "bad-code") return null;
  return `http://127.0.0.1:${port || DEFAULT_HUB_PORT}/quotes/k/${encodeURIComponent(code)}/`;
}

export class QuotesApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "QuotesApiError";
  }
}

async function call<T>(method: string, rel: string, body?: BodyInit | object): Promise<T> {
  const base = quotesBase();
  if (!base) throw new QuotesApiError("Pair this browser with the local bridge (Settings > MCP) to work on Quotes.", 0);
  const raw = body instanceof Blob || body instanceof ArrayBuffer || body instanceof Uint8Array;
  let res: Response;
  try {
    res = await fetch(base + rel, {
      method,
      cache: "no-store",
      ...(body === undefined ? {} : raw ? { body: body as BodyInit, headers: { "Content-Type": "application/octet-stream" } } : { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }),
    });
  } catch {
    throw new QuotesApiError(isDesktop() ? "The app couldn't reach its Quotes service." : "Couldn't reach the local OpenReel bridge. Is openreel-mcp running?", 0);
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new QuotesApiError(data.error ?? `HTTP ${res.status}`, res.status);
  return data;
}

const enc = (rel: string) => rel.split("/").map(encodeURIComponent).join("/");
export const batchFileUrl = (key: string, rel: string) => (quotesBase() ? `${quotesBase()}b/${key}/file/${enc(rel)}` : null);
export const characterFileUrl = (brand: string, id: string, rel: string) => (quotesBase() ? `${quotesBase()}characters/${brand}/${encodeURIComponent(id)}/file/${enc(rel)}` : null);
export const libraryFileUrl = (brand: string, rel: string) => (quotesBase() ? `${quotesBase()}library/${brand}/file/${enc(rel)}` : null);

// ---- types the API returns ----

export interface CharacterView {
  readonly id: string;
  readonly name: string;
  readonly version: number;
  readonly status: "draft" | "approved";
  readonly portrait?: string;
  readonly sheet?: string;
  readonly cutout?: string;
  readonly voice?: { provider: string; name?: string; id?: string };
  readonly accent?: string;
  readonly looks: ReadonlyArray<{ id: string; name: string; still?: string }>;
}

export interface LibraryView {
  readonly dir: string;
  readonly paper?: string;
  readonly photos: readonly string[];
}

export interface BatchView {
  readonly batch: QuoteBatch;
  readonly key: string;
  readonly dir: string;
  readonly history: { undo: string[]; redo: string[] };
  readonly warnings: readonly ScriptWarning[];
  readonly exportDir: string;
  readonly characters: readonly CharacterView[];
  readonly library: LibraryView;
}

export interface BatchEntry {
  readonly key: string;
  readonly dir: string;
  readonly id: string;
  readonly name: string;
  readonly brand: string;
  readonly owner: string;
  readonly updatedAt: string;
  readonly counts: { items: number; drafts: number; scriptApproved: number; approved: number; rejected: number; exported: number; warnings: number };
  readonly presenter: string;
  readonly budget?: number;
  readonly estimate: { low: number | null; high: number | null };
}

export interface BulkReport {
  readonly changed: string[];
  readonly skipped: Array<{ id: string; reason: string }>;
}

export type BulkAction = "approve-script" | "approve-final" | "reject" | "reopen" | "duplicate" | "delete" | "patch";

export const listBatches = (brand?: string) => call<{ batches: BatchEntry[]; ventures: string[] }>("GET", `batches${brand ? `?brand=${brand}` : ""}`);
export const listCharacters = (brand: string) => call<{ characters: CharacterView[] }>("GET", `characters/${brand}`);
export const planBrief = (brief: Partial<Brief>) => call<Plan & { brief: Brief; unknown: string[] }>("POST", "plan", { brief });
export const createBatch = (brief: Partial<Brief>, scripts?: string) => call<BatchView>("POST", "batches", { brief, ...(scripts ? { scripts } : {}) });
export const libraryOf = (brand: string) => call<LibraryView>("GET", `library/${brand}`);
export const makeCharacterCutout = (brand: string, id: string) => call<CharacterView>("POST", `characters/${brand}/${encodeURIComponent(id)}/cutout`);
export const putExport = (key: string, id: string, revision: number, ext: "mp4" | "png", bytes: Blob | Uint8Array) => call<{ file: string }>("PUT", `b/${key}/export/${encodeURIComponent(id)}/${revision}.${ext}`, bytes);
export const finishExport = (key: string, id: string, body: { revision: number; files: string[]; srt?: string; durationSec?: number }) =>
  call<BatchView & { files: string[]; manifest: string }>("POST", `b/${key}/export/${encodeURIComponent(id)}/finish`, body);

// ---- the open batch ----

interface QuotesState {
  view: BatchView | null;
  busy: string | null;
  error: string | null;
  /** Last batch-action report (rows changed / skipped and why). */
  report: (BulkReport & { action: string }) | null;
  open: (key: string) => Promise<BatchView | null>;
  take: (view: BatchView) => void;
  close: () => void;
  refresh: () => Promise<void>;
  setUi: (ui: BatchUi) => void;
  patchBatch: (body: { name?: string; brief?: Partial<Brief> }) => Promise<void>;
  editItem: (id: string, patch: Partial<QuoteItem>, force?: boolean) => Promise<{ changed: string[]; skipped: string[] } | null>;
  bulk: (ids: readonly string[], action: BulkAction, extra?: { patch?: Partial<QuoteItem>; reason?: string }) => Promise<BulkReport | null>;
  paste: (text: string, ids?: readonly string[]) => Promise<void>;
  importMedia: (path: string, kind: "cutout" | "clip" | "audio" | "image", id?: string) => Promise<void>;
  cutout: (id: string, path: string) => Promise<void>;
  undo: (redo?: boolean) => Promise<void>;
}

export const useQuotesStore = create<QuotesState>((set, get) => {
  const key = (): string => {
    const v = get().view;
    if (!v) throw new Error("No batch is open");
    return v.key;
  };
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
  let uiTimer: ReturnType<typeof setTimeout> | null = null;
  return {
    view: null,
    busy: null,
    error: null,
    report: null,
    open: (k) => guard("Opening", async () => {
      const view = await call<BatchView>("GET", `b/${k}`);
      set({ view, report: null });
      return view;
    }),
    take: (view) => set({ view }),
    close: () => set({ view: null, error: null, report: null }),
    refresh: async () => {
      if (!get().view) return;
      try {
        set({ view: await call<BatchView>("GET", `b/${key()}`) });
      } catch (error) {
        set({ error: error instanceof Error ? error.message : String(error) });
      }
    },
    // Where the person is (tab, selection, filters, open row): shown at once, saved shortly after.
    setUi: (ui) => {
      const v = get().view;
      if (!v) return;
      const next = { ...(v.batch.ui ?? {}), ...ui };
      set({ view: { ...v, batch: { ...v.batch, ui: next } } });
      if (uiTimer) clearTimeout(uiTimer);
      const k = v.key;
      // The server merges ui, so a cleared field (closing the open row) is sent as null, not left out.
      const wire = Object.fromEntries(Object.entries(next).map(([f, x]) => [f, x === undefined ? null : x]));
      uiTimer = setTimeout(() => void call("PATCH", `b/${k}`, { ui: wire }).catch(() => undefined), 400);
    },
    patchBatch: async (body) => {
      await guard("Saving", async () => set({ view: await call<BatchView>("PATCH", `b/${key()}`, body) }));
    },
    editItem: (id, patch, force = false) =>
      guard("Saving", async () => {
        const r = await call<BatchView & { changed: string[]; skipped: string[] }>("PATCH", `b/${key()}/items/${encodeURIComponent(id)}`, { patch, force });
        set({ view: r });
        return { changed: r.changed, skipped: r.skipped };
      }),
    bulk: (ids, action, extra = {}) =>
      guard("Working", async () => {
        const r = await call<BatchView & { report: BulkReport }>("POST", `b/${key()}/bulk`, { ids, action, ...extra });
        set({ view: r, report: { ...r.report, action } });
        return r.report;
      }),
    paste: async (text, ids) => {
      await guard("Pasting", async () => {
        const r = await call<BatchView & { report: BulkReport & { unused: number } }>("POST", `b/${key()}/paste`, { text, ...(ids?.length ? { ids } : {}) });
        set({ view: r, report: { ...r.report, action: "paste" } });
      });
    },
    importMedia: async (path, kind, id) => {
      await guard("Importing", async () => set({ view: await call<BatchView>("POST", `b/${key()}/media`, { path, kind, ...(id ? { id } : {}) }) }));
    },
    cutout: async (id, path) => {
      await guard("Cutting out", async () => set({ view: await call<BatchView>("POST", `b/${key()}/cutout`, { id, path }) }));
    },
    undo: async (redo = false) => {
      await guard(redo ? "Redo" : "Undo", async () => set({ view: await call<BatchView>("POST", `b/${key()}/${redo ? "redo" : "undo"}`) }));
    },
  };
});

/** Ask the studio host to show a batch (the host listens to this store). */
interface QuotesHostState {
  openKey: string | null;
  /** Show the new-batch brief instead of a batch. */
  newBrief: { brand: string } | null;
  show: (key: string) => void;
  startNew: (brand: string) => void;
  hide: () => void;
}
export const useQuotesHost = create<QuotesHostState>((set) => ({
  openKey: null,
  newBrief: null,
  show: (k) => set({ openKey: k, newBrief: null }),
  startNew: (brand) => set({ newBrief: { brand }, openKey: null }),
  hide: () => {
    set({ openKey: null, newBrief: null });
    useQuotesStore.getState().close();
  },
}));
