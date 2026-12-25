// Start the local interactive viewer page.
//
//   npm run viewer
//   npm run viewer -- --port 5000

import { startViewerServer } from "../viewer/server.ts";

function parsePort(argv: string[]): number {
  let port = 4321;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--port" || a === "-p") {
      const v = Number(argv[++i]);
      if (!Number.isInteger(v) || v < 0 || v > 65535) {
        throw new Error("--port must be an integer between 0 and 65535");
      }
      port = v;
    } else if (a === "--help" || a === "-h") {
      console.log("Usage: npm run viewer -- [--port N]   (default port 4321)");
      process.exit(0);
    } else {
      throw new Error(`unknown argument "${a}" (try --help)`);
    }
  }
  return port;
}

let port: number;
try {
  port = parsePort(process.argv.slice(2));
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}

try {
  const viewer = await startViewerServer({ port });
  console.log(`Ash M0 viewer: ${viewer.url}`);
  console.log("Open that address in your browser. Drag = orbit, shift/right-drag = pan, wheel = zoom. Ctrl+C to stop.");
  const stop = async (): Promise<void> => {
    await viewer.close();
    process.exit(0);
  };
  process.on("SIGINT", () => void stop());
  process.on("SIGTERM", () => void stop());
} catch (err) {
  const e = err as NodeJS.ErrnoException;
  if (e && e.code === "EADDRINUSE") {
    console.error(`port ${port} is already in use — try: npm run viewer -- --port ${port + 1}`);
  } else {
    console.error(err instanceof Error ? err.message : String(err));
  }
  process.exit(1);
}
