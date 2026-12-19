# Cafe Content: carousels, brands and CLI chat agents (DLT Cafe)

DLT Cafe additions to OpenReel. Our code lives in its own modules so upstream merges stay clean.

## Carousels

- **Model**: `packages/carousel` — the portable `openreel-carousel` v1 document (`carousel.openreel.json`, stored in
  the run folder): 2–20 slides, aspect 4:5 (default), 1:1 or 9:16; a slide is a still (PNG/JPG), a loop (MP4) or a live
  HyperFrames HTML slide. Review notes reuse `@openreel/review` (clipId = slide id). `parts.ts` reads and writes the
  `data-edit` marks of live slides; `brand.ts` handles brand sheets, palettes and contrast (4.5:1).
- **File layer**: `packages/mcp-bridge/src/carousel/` — brands, styles, runs (undo/redo history in
  `<run>/.openreel/history.json`), media slots, render and export jobs, run by the person's carousel-studio skill
  (`~/DLT-Cafe/03-shared/skills/custom/carousel-studio`, read at runtime, never committed). One HTTP-style API
  (`api.ts`) served by the desktop app on `app://openreel/__dltcafe/carousel/` and by the hub on
  `/carousel/k/<pairing code>/` (writes need an allowed Origin). Files outside approved folders
  (`OPENREEL_MEDIA_ROOTS`, default `~/DLT-Cafe`) are refused.
- **Screens**: `apps/web/src/components/dltcafe/carousel/` (studio: slide strip, canvas, control panel, notes, post,
  advanced code tab, phone preview, chat panel) and `.../brand/BrandLibrary.tsx` (six ventures, brand doc, colours,
  files, recoloured styles, inspiration boards → style requests). Home screen sections: Carousels, Brands.
- **Brand rule**: colours come only from `sheet/brand-sheet.json` or the hex values under "## Colours" in
  `brand-doc.md`. A brand recolours the 7 styles; it never redesigns them.

## MCP tools (`packages/agent/src/registry-dltcafe-carousel.ts`)

`list_brands`, `get_brand`, `update_brand_style_request`, `list_carousel_styles`, `list_carousels`,
`list_carousel_requests`, `create_carousel`, `get_carousel`, `open_carousel`, `update_carousel_slide`,
`set_carousel_slide_media`, `arrange_carousel_slides`, `delete_carousel_slide` (destructive: keeps its confirmation),
`get_carousel_slide_code`, `set_carousel_slide_code`, `update_carousel`, `render_carousel_slide`,
`list_carousel_notes`, `reply_carousel_note`, `resolve_carousel_note`, `export_carousel`. They call the same API as
the studio, so the person sees (and can undo) what the agent changes.

## Claude Code and Codex in the chat

- `packages/mcp-bridge/src/cli-agents/` runs the person's own CLI: `claude -p --output-format stream-json
  --input-format stream-json --permission-prompts host` or `codex exec --json` (resume: `--resume <id>` /
  `exec resume <id>`), in the project folder (the open carousel's run folder, else `~/DLT-Cafe`), with the login
  shell's PATH. Desktop: main process over IPC (`dltcafe:agents:*`). Browser: hub `/agents/k/<pairing code>/…`,
  every request needs the pairing code and an allowed Origin.
- The CLIs sign in and talk to their providers themselves. Cafe Content never reads, copies or stores their
  credentials and calls no provider API on this path. Status uses the CLIs' own `auth status` / `login status`;
  Connect uses their own `mcp add` to register the openreel MCP server.
- Claude Code's permission prompts appear in the chat's confirm card; nothing is approved without an answer.
  Codex `exec` can't ask, so it runs with `sandbox_mode="read-only"` unless the person ticks "Let Codex write files".
  OpenReel's destructive MCP tools keep their own confirmation (or "Trusted local").
- Stop kills the process. Each answer says which agent and model answered and the exit status.
