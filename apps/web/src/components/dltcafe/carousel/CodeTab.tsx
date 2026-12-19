// DLT Cafe: Advanced: the slide's code (a live slide's HyperFrames HTML, or a static
// style's template for this run). Saving writes it back to the run folder as one
// undoable step; the canvas reloads with the change.
import React, { useEffect, useState } from "react";
import { Save } from "lucide-react";
import { useCarouselStore } from "../../../services/dltcafe/carousel";

export const CodeTab: React.FC = () => {
  const selected = useCarouselStore((s) => s.selected);
  const rev = useCarouselStore((s) => s.rev);
  const getCode = useCarouselStore((s) => s.getCode);
  const putCode = useCarouselStore((s) => s.putCode);
  const [code, setCode] = useState<{ text: string; path: string; shared: boolean } | null>(null);
  const [text, setText] = useState("");
  useEffect(() => {
    let live = true;
    void getCode().then((c) => {
      if (!live || !c) return;
      setCode(c);
      setText(c.text);
    });
    return () => {
      live = false;
    };
    // Reload after undo/redo or an agent edit.
  }, [selected, rev, getCode]);
  if (!code) return <p className="p-3 text-[12px] text-fg-muted">Loading code…</p>;
  const dirty = text !== code.text;
  return (
    <div className="flex h-full min-h-0 flex-col gap-2 p-3">
      <div className="flex items-center gap-2 text-[11px] text-fg-muted">
        <span className="flex-1 truncate font-mono">{code.path}</span>
        <button type="button" disabled={!dirty} onClick={() => void putCode(text)}
          className="inline-flex h-7 items-center gap-1 rounded-md bg-accent px-2.5 text-[12px] font-medium text-white disabled:opacity-40">
          <Save size={12} /> Save &amp; preview
        </button>
      </div>
      {code.shared && <p className="text-[11px] text-amber-600 dark:text-amber-400">This style's template is shared by every slide: a change shows on all of them (this run only).</p>}
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "s") {
            e.preventDefault();
            if (dirty) void putCode(text);
          }
        }}
        spellCheck={false}
        className="min-h-[300px] flex-1 resize-none rounded-md border border-border bg-bg p-2 font-mono text-[11px] leading-[1.45] focus:border-accent focus:outline-none"
      />
    </div>
  );
};
