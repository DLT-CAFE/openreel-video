// DLT Cafe: the brand library. The six ventures' brand folders (reference/brand): the
// brand doc (read and edit), colours, logos, fonts, characters, photos, the carousel
// styles in the brand's colours, and inspiration boards that can become a brand style
// (the request goes to the agent, which builds it with carousel-studio).
import React, { useEffect, useState } from "react";
import { ArrowLeft, Images, Pencil, Save, Sparkles, Wand2 } from "lucide-react";
import { contrastWarning } from "@openreel/carousel";
import {
  api, brandFileUrl, getBrand, listBrands, listStyles, saveBrandDoc, stylePreviewUrl, type BrandDetail, type BrandSummary, type CarouselStyleView,
} from "../../../services/dltcafe/carousel";
import { toast } from "../../../stores/notification-store";
import { CarouselsView } from "../carousel/CarouselsView";
import { ExpandButton, StyleCover, StyleViewer } from "../carousel/StyleViewer";
import { NewCarouselDialog } from "../carousel/NewCarouselDialog";

const Swatch: React.FC<{ name: string; hex?: string }> = ({ name, hex }) => (
  <div className="flex items-center gap-2">
    <span className="h-8 w-8 rounded-md border border-border" style={{ background: hex ?? "transparent" }} />
    <span className="text-[11px]"><span className="block font-medium capitalize">{name.replace("_", " ")}</span><span className="font-mono text-fg-muted">{hex ?? "—"}</span></span>
  </div>
);

const BrandCard: React.FC<{ b: BrandSummary; onOpen: () => void }> = ({ b, onOpen }) => (
  <button type="button" onClick={onOpen} className="flex flex-col gap-2 rounded-xl border border-border bg-bg-1 p-4 text-left hover:border-accent/50">
    <div className="flex items-center gap-2">
      <span className="text-[15px] font-semibold">{b.name}</span>
      {!b.docFilled && <span className="rounded bg-amber-500/15 px-1.5 text-[10px] text-amber-600 dark:text-amber-400">brand doc to fill in</span>}
    </div>
    <div className="flex h-5 gap-1">
      {Object.values(b.colors).filter(Boolean).map((c, i) => <span key={i} className="h-5 w-5 rounded" style={{ background: c }} />)}
      {!Object.values(b.colors).some(Boolean) && <span className="text-[11px] text-fg-muted">No colours yet</span>}
    </div>
    <span className="text-[11px] text-fg-muted">{b.counts.logos ?? 0} logos · {b.counts.photos ?? 0} photos · {b.counts.characters ?? 0} characters · {b.boards.length} boards · {b.carousels} carousels</span>
  </button>
);

/** A 1080x1350 page scaled to the width of its box. */
const FitFrame: React.FC<{ src?: string; title: string }> = ({ src, title }) => {
  const ref = React.useRef<HTMLDivElement>(null);
  const [k, setK] = useState(0.17);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => setK(el.clientWidth / 1080 || 0.17);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={ref} className="absolute inset-0">
      <iframe title={title} src={src} loading="lazy" sandbox="allow-scripts" {...({ credentialless: "" } as Record<string, string>)}
        style={{ width: 1080, height: 1350, transform: `scale(${k})`, transformOrigin: "0 0" }} className="pointer-events-none absolute left-0 top-0 border-0" />
    </div>
  );
};

const StylePreview: React.FC<{ s: CarouselStyleView; brand: string; recolour: boolean; onUse: () => void; onView: () => void }> = ({ s, brand, recolour, onUse, onView }) => (
  <div className="overflow-hidden rounded-lg border border-border bg-bg-1">
    <div role="button" tabIndex={0} onClick={onView} onKeyDown={(e) => e.key === "Enter" && onView()} title="View large and swipe" className="group relative aspect-[4/5] w-full cursor-zoom-in overflow-hidden bg-black">
      {recolour && s.recolourable ? <FitFrame title={s.name} src={stylePreviewUrl(s.id, brand)} /> : <StyleCover style={s} className="h-full w-full" />}
      <ExpandButton onClick={onView} />
    </div>
    <div className="flex items-center gap-1 px-2 py-1.5">
      <span className="min-w-0 flex-1 truncate text-[12px] font-medium">{s.name}</span>
      <button type="button" onClick={onUse} className="text-[11px] text-accent hover:underline">Use</button>
    </div>
  </div>
);

const BrandPage: React.FC<{ id: string; onBack: () => void }> = ({ id, onBack }) => {
  const [b, setB] = useState<BrandDetail | null>(null);
  const [styles, setStyles] = useState<CarouselStyleView[]>([]);
  const [editing, setEditing] = useState(false);
  const [doc, setDoc] = useState("");
  const [newWith, setNewWith] = useState<{ media?: string[]; style?: string } | null>(null);
  const [viewing, setViewing] = useState<CarouselStyleView | null>(null);
  const load = () => {
    void getBrand(id).then((d) => { setB(d); setDoc(d.doc); }).catch((e: Error) => toast.error("Brand", e.message));
    void listStyles(id).then((r) => setStyles(r.styles)).catch(() => undefined);
  };
  useEffect(load, [id]);
  if (!b) return <p className="text-[12px] text-fg-muted">Loading {id}…</p>;
  const colors = b.sheet.colors ?? {};
  const hasColours = Object.values(colors).some(Boolean);
  const textWarn = colors.text && colors.background ? contrastWarning(colors.text, colors.background) : null;
  const requestFor = (board: string) => b.styleRequests.find((r) => r.board === board);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-2">
        <button type="button" onClick={onBack} aria-label="All brands" className="grid h-8 w-8 place-items-center rounded-md hover:bg-bg-2"><ArrowLeft size={16} /></button>
        <h2 className="flex-1 text-[18px] font-semibold">{b.name}</h2>
        <button type="button" onClick={() => setNewWith({})} className="inline-flex h-8 items-center gap-1.5 rounded-md bg-accent px-3 text-[12px] font-medium text-white"><Images size={14} /> New carousel</button>
      </div>

      <section className="grid gap-4 lg:grid-cols-[1fr_280px]">
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex items-center gap-2">
            <h3 className="flex-1 text-[13px] font-semibold">Brand doc</h3>
            {editing ? (
              <button type="button" onClick={async () => { try { setB(await saveBrandDoc(id, doc)); setEditing(false); toast.success("Saved", "brand-doc.md updated"); load(); } catch (e) { toast.error("Couldn't save", e instanceof Error ? e.message : String(e)); } }}
                className="inline-flex h-7 items-center gap-1 rounded-md bg-accent px-2 text-[12px] text-white"><Save size={12} /> Save</button>
            ) : (
              <button type="button" onClick={() => setEditing(true)} className="inline-flex h-7 items-center gap-1 rounded-md border border-border px-2 text-[12px] hover:bg-bg-2"><Pencil size={12} /> Edit</button>
            )}
          </div>
          {editing ? (
            <textarea value={doc} onChange={(e) => setDoc(e.target.value)} rows={22} spellCheck className="rounded-md border border-border bg-bg p-3 font-mono text-[12px] focus:border-accent focus:outline-none" />
          ) : (
            <div className="max-h-[420px] overflow-y-auto whitespace-pre-wrap rounded-md border border-border bg-bg-1 p-3 text-[12px] leading-relaxed">{b.doc || "No brand-doc.md yet."}</div>
          )}
          <p className="text-[11px] text-fg-muted">Colours come from <span className="font-mono">sheet/brand-sheet.json</span>, or the hex values in the doc's Colours section. They are never made up.</p>
        </div>
        <div className="flex flex-col gap-3">
          <h3 className="text-[13px] font-semibold">Colours</h3>
          {hasColours ? (
            <div className="grid grid-cols-2 gap-2">{Object.entries(colors).map(([k, v]) => <Swatch key={k} name={k} hex={v} />)}</div>
          ) : (
            <p className="text-[12px] text-fg-muted">Add hex values under “## Colours” in the brand doc (e.g. “- Accent: #ff6a1f”).</p>
          )}
          {textWarn && <p className="text-[11px] text-amber-600 dark:text-amber-400">Text on background: {textWarn}</p>}
          {b.liveThemeWarnings.map((w) => <p key={w} className="text-[11px] text-amber-600 dark:text-amber-400">{w}</p>)}
          {b.sheet.handle && <p className="text-[12px]">Handle: <span className="font-mono">{b.sheet.handle}</span></p>}
          {(b.files.fonts ?? []).length > 0 && (
            <div><h4 className="text-[12px] font-medium">Fonts</h4>{b.files.fonts!.map((f) => <p key={f} className="font-mono text-[11px] text-fg-2">{f}</p>)}</div>
          )}
        </div>
      </section>

      {(["logos", "characters", "photos"] as const).map((g) => (b.files[g] ?? []).length > 0 && (
        <section key={g} className="flex flex-col gap-2">
          <h3 className="text-[13px] font-semibold capitalize">{g}</h3>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-2">
            {b.files[g]!.filter((f) => /\.(jpe?g|png|webp|gif|svg|mp4|mov|webm)$/i.test(f)).map((f) => (
              <div key={f} className="group relative overflow-hidden rounded-md border border-border bg-bg-1">
                {/\.(mp4|mov|webm)$/i.test(f) ? <video src={brandFileUrl(id, `${g}/${f}`)} muted loop autoPlay className="aspect-square w-full object-cover" /> : <img src={brandFileUrl(id, `${g}/${f}`)} alt={f} className={`aspect-square w-full ${g === "logos" ? "object-contain p-3" : "object-cover"}`} />}
                {g !== "logos" && (
                  <button type="button" onClick={() => setNewWith({ media: [`${b.dir}/${g}/${f}`] })} className="absolute inset-x-1 bottom-1 hidden rounded bg-black/70 py-1 text-[10px] text-white group-hover:block">New carousel from this</button>
                )}
              </div>
            ))}
          </div>
        </section>
      ))}

      <section className="flex flex-col gap-2">
        <h3 className="text-[13px] font-semibold">Carousel styles{hasColours ? ` in ${b.name}'s colours` : ""}</h3>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3">
          {styles.filter((s) => s.kind !== "theme").map((s) => <StylePreview key={s.id} s={s} brand={id} recolour={hasColours && s.engine === "static"} onUse={() => setNewWith({ style: s.id })} onView={() => setViewing(s)} />)}
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="text-[13px] font-semibold">Inspiration boards</h3>
        {Object.keys(b.boardFiles).length === 0 && <p className="text-[12px] text-fg-muted">Put reference images in <span className="font-mono">{b.dir}/inspiration/&lt;board&gt;/</span> and build a style from them.</p>}
        {Object.entries(b.boardFiles).map(([board, files]) => {
          const req = requestFor(board);
          return (
            <div key={board || "_"} className="flex flex-col gap-2 rounded-lg border border-border p-3">
              <div className="flex items-center gap-2">
                <span className="flex-1 text-[12px] font-medium">{board || "Loose images"} <span className="font-normal text-fg-muted">· {files.length}</span></span>
                {req && <span className="text-[11px] text-fg-muted">{req.status === "done" ? `Built${req.styleId ? `: ${req.styleId}` : ""}` : req.status === "waiting" ? "Waiting for the agent" : req.status}</span>}
                <button type="button" onClick={async () => {
                  try { await api("POST", `brands/${id}/style-request`, { board }); toast.success("Sent to the agent", `Ask in chat: “build the ${b.name} style from the ${board || "inspiration"} board”.`); load(); } catch (e) { toast.error("Couldn't send", e instanceof Error ? e.message : String(e)); }
                }} className="inline-flex h-7 items-center gap-1 rounded-md border border-border px-2 text-[12px] hover:bg-bg-2"><Wand2 size={12} /> Build style from this</button>
              </div>
              <div className="flex gap-1.5 overflow-x-auto">
                {files.slice(0, 12).map((f) => <img key={f} src={brandFileUrl(id, `inspiration/${board ? `${board}/` : ""}${f}`)} alt={f} className="h-24 w-auto shrink-0 rounded object-cover" />)}
              </div>
            </div>
          );
        })}
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="flex items-center gap-1.5 text-[13px] font-semibold"><Sparkles size={14} /> {b.name} carousels</h3>
        <CarouselsView brand={id} compact />
      </section>
      {viewing && <StyleViewer style={viewing} brand={id} onClose={() => setViewing(null)} onUse={() => { setNewWith({ style: viewing.id }); setViewing(null); }} />}
      {newWith && <NewCarouselDialog onClose={() => { setNewWith(null); load(); }} initialBrand={id} initialMedia={newWith.media} initialStyle={newWith.style} />}
    </div>
  );
};

export const BrandLibrary: React.FC = () => {
  const [brands, setBrands] = useState<BrandSummary[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    void listBrands().then((r) => setBrands(r.brands)).catch((e: Error) => setErr(e.message));
  }, [open]);
  if (open) return <BrandPage id={open} onBack={() => setOpen(null)} />;
  return (
    <div className="flex flex-col gap-3">
      {err && <p className="text-[12px] text-red-500">{err}</p>}
      {!brands && !err && <p className="text-[12px] text-fg-muted">Loading brands…</p>}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
        {brands?.map((b) => <BrandCard key={b.id} b={b} onOpen={() => setOpen(b.id)} />)}
      </div>
    </div>
  );
};
