// DLT Cafe: carousels and brands for the desktop editor, on the app's own scheme
// (app://openreel/__dltcafe/carousel/…). Same API as the web bridge hub
// (packages/mcp-bridge/src/carousel/api.ts), minus the pairing code: only this
// app's pages can load app:// URLs.
import { net } from "electron";
import { pathToFileURL } from "node:url";
import { handleCarouselApi } from "../../../../packages/mcp-bridge/src/carousel/api";
import { contentTypeOf } from "../../../../packages/mcp-bridge/src/carousel/config";

export const CAROUSEL_PREFIX = "/__dltcafe/carousel/";

export async function handleCarouselRequest(request: Request, pathname: string): Promise<Response> {
  const rel = pathname.slice(CAROUSEL_PREFIX.length);
  const url = new URL(request.url);
  const reply = await handleCarouselApi(request.method, rel, url.searchParams, () => request.text());
  const base = { "Cache-Control": "no-store", "Cross-Origin-Resource-Policy": "same-origin" };
  if ("json" in reply) return new Response(JSON.stringify(reply.json), { status: reply.status, headers: { ...base, "Content-Type": "application/json; charset=utf-8" } });
  if ("html" in reply) return new Response(reply.html, { status: reply.status, headers: { ...base, "Content-Type": "text/html; charset=utf-8" } });
  const upstream = await net.fetch(pathToFileURL(reply.file).toString(), { headers: request.headers });
  const headers = new Headers(upstream.headers);
  headers.set("Content-Type", contentTypeOf(reply.file));
  for (const [k, v] of Object.entries(base)) headers.set(k, v);
  // Slide previews run in a sandboxed (opaque-origin) iframe; let it load its own fonts and assets.
  headers.set("Access-Control-Allow-Origin", "*");
  return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers });
}
