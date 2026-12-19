import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const files = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/style.css", ["style.css", "text/css; charset=utf-8"]],
  ...["main.js", "photo-worker.js", "cut.js"].map((file) => [
    `/${file}`,
    [file, "text/javascript; charset=utf-8"],
  ]),
]);
const csp = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "worker-src 'self'",
  "connect-src 'none'",
  "img-src data:",
  "form-action 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join("; ");
const port = Number(process.env.PHOTO_PORT ?? 4183);
const host = process.argv[2] ?? "127.0.0.1";

createServer(async (request, response) => {
  response.setHeader("Content-Security-Policy", csp);
  response.setHeader("X-Content-Type-Options", "nosniff");
  const entry = files.get(request.url);
  if (request.method !== "GET" || !entry) {
    response.writeHead(404).end();
    return;
  }
  try {
    const [name, type] = entry;
    const body = await readFile(new URL(name, import.meta.url));
    response.writeHead(200, { "Content-Type": type }).end(body);
  } catch {
    response.writeHead(500).end();
  }
}).listen(port, host, () => {
  console.log(`Photo experiment listening on http://${host}:${port}`);
});
