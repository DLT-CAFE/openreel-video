# openreel-mcp (DLT Cafe)

One local MCP connector for OpenReel in the desktop app **and** in the browser.

```
Claude Desktop / Claude Code --stdio--> openreel-mcp --HTTP--> OpenReel desktop app (if running)
                                                    \--HTTP--> hub 127.0.0.1:47615 --WebSocket--> paired browser tab
```

## Use it
- **Claude config**: the desktop app ships it at
  `/Applications/OpenReel.app/Contents/Resources/app.asar.unpacked/dist/mcp-shim/index.js`
  (`claude mcp add openreel -s user -- node <that path>`). Settings > MCP shows the exact snippet.
- **Pair a browser tab** (once per browser):
  1. Get the code: desktop app > Settings > MCP > "Pair a browser tab" (Copy code / Copy pairing link),
     or `openreel-mcp pair` in Terminal (prints the code and a link), or ask Claude.
  2. In the browser: open the link (it asks before pairing), or Settings > MCP > paste the code > Pair this tab.
  3. The status turns green: "Paired: Claude can use this tab".
- **Terminal command**: desktop app > OpenReel menu > "Install Command Line Tool…" (or Settings > MCP >
  Install command) writes `~/.local/bin/openreel-mcp`, which runs the bridge with the app's own runtime
  (no Node needed). Without it: `node "<path above>" pair`.
- **New code**: Settings > MCP > New code (asks first). Paired tabs are dropped and must pair again.

Commands: `openreel-mcp` (stdio server), `openreel-mcp hub`, `openreel-mcp pair`, `openreel-mcp status`.

## Security
Loopback only (Host header checked). The HTTP side needs the shim token and refuses browser requests; the
WebSocket needs an allowed Origin (localhost dev ports; `OPENREEL_MCP_ALLOWED_ORIGINS` or `allowedOrigins` in
the state file for more) and the pairing code within 5 s. Codes and tokens live in `~/.openreel/mcp-web-bridge.json`
(0600). Destructive/expensive tools still need "Auto-allow destructive actions" in the editor.

Creator styles for a paired tab are served at `/styles/k/<code>/…` (see src/styles.ts).
