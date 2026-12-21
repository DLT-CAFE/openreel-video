import { protocol, net } from "electron";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { handleStylesRequest, STYLES_PREFIX } from "./dltcafe-styles"; // DLT Cafe: creator styles
import { CAROUSEL_PREFIX, handleCarouselRequest } from "./dltcafe-carousel"; // DLT Cafe: carousels, brands
import { handleQuotesRequest, QUOTES_PREFIX } from "./dltcafe-quotes"; // DLT Cafe: Quotes batches

const SCHEME = "app";

export function registerAppSchemePrivileges(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true,
      },
    },
  ]);
}

export function handleAppScheme(rendererRoot: string): void {
  protocol.handle(SCHEME, async (request) => {
    const url = new URL(request.url);
    let pathname = decodeURIComponent(url.pathname);
    if (pathname === "/" || pathname === "") pathname = "/index.html";
    if (pathname === "/motion") pathname = "/index.html";
    if (pathname.startsWith(STYLES_PREFIX)) return handleStylesRequest(request, pathname); // DLT Cafe
    if (pathname.startsWith(CAROUSEL_PREFIX)) return handleCarouselRequest(request, pathname); // DLT Cafe
    if (pathname.startsWith(QUOTES_PREFIX)) return handleQuotesRequest(request, pathname); // DLT Cafe

    const root = path.normalize(rendererRoot);
    const resolved = path.normalize(path.join(root, pathname));
    const rel = path.relative(root, resolved);
    if (rel !== "" && (rel === ".." || rel.startsWith(".." + path.sep) || path.isAbsolute(rel))) {
      return new Response("Forbidden", { status: 403 });
    }

    let response: Response;
    try {
      response = await net.fetch(pathToFileURL(resolved).toString());
    } catch {
      response = await net.fetch(pathToFileURL(path.join(rendererRoot, "index.html")).toString());
    }

    const headers = new Headers(response.headers);
    headers.set("Cross-Origin-Opener-Policy", "same-origin");
    headers.set("Cross-Origin-Embedder-Policy", "require-corp");
    headers.set("Cross-Origin-Resource-Policy", "same-origin");
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  });
}

export const APP_ORIGIN = `${SCHEME}://openreel`;
export const APP_INDEX = `${APP_ORIGIN}/index.html`;
