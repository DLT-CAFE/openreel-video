// DLT Cafe: Quotes batches, characters and exports for the desktop editor, on the app's own
// scheme (app://openreel/__dltcafe/quotes/…). Same API as the web bridge hub
// (packages/mcp-bridge/src/quotes/api.ts), minus the pairing code: only this app's pages can
// load app:// URLs.
import { net } from "electron";
import { pathToFileURL } from "node:url";
import { handleQuotesApi, MAX_EXPORT_BYTES } from "../../../../packages/mcp-bridge/src/quotes/api";
import { contentTypeOf } from "../../../../packages/mcp-bridge/src/carousel/config";

export const QUOTES_PREFIX = "/__dltcafe/quotes/";

export async function handleQuotesRequest(request: Request, pathname: string): Promise<Response> {
  const rel = pathname.slice(QUOTES_PREFIX.length);
  const url = new URL(request.url);
  const readBytes = async (): Promise<Buffer> => {
    const buf = Buffer.from(await request.arrayBuffer());
    if (buf.length > MAX_EXPORT_BYTES) throw new Error("File too large");
    return buf;
  };
  const reply = await handleQuotesApi(request.method, rel, url.searchParams, () => request.text(), readBytes);
  const base = { "Cache-Control": "no-store", "Cross-Origin-Resource-Policy": "same-origin" };
  if ("json" in reply) return new Response(JSON.stringify(reply.json), { status: reply.status, headers: { ...base, "Content-Type": "application/json; charset=utf-8" } });
  const upstream = await net.fetch(pathToFileURL(reply.file).toString(), { headers: request.headers });
  const headers = new Headers(upstream.headers);
  headers.set("Content-Type", contentTypeOf(reply.file));
  for (const [k, v] of Object.entries(base)) headers.set(k, v);
  return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers });
}
