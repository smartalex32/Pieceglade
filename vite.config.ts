import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { defineConfig } from "vite";

const installFiles = [
  "manifest.webmanifest",
  "icons/pieceglade-180.png",
  "icons/pieceglade-192.png",
  "icons/pieceglade-512.png",
];

export default defineConfig({
  build: { assetsInlineLimit: 0 },
  plugins: [
    {
      name: "pieceglade-offline",
      apply: "build",
      transformIndexHtml() {
        return [
          {
            tag: "meta",
            attrs: {
              "http-equiv": "Content-Security-Policy",
              content:
                "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob:; font-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'",
            },
            injectTo: "head-prepend",
          },
        ];
      },
      async writeBundle({ dir }, bundle) {
        if (!dir)
          throw new Error("The offline build needs an output directory.");
        const files = [...Object.keys(bundle), ...installFiles].sort();
        const worker = await readFile(
          new URL("./src/offline-worker.js", import.meta.url),
          "utf8",
        );
        const version = createHash("sha256")
          .update(worker)
          .update(JSON.stringify(files));
        const integrity = [];
        for (const file of files) {
          const bytes = await readFile(join(dir, file));
          version.update(bytes);
          integrity.push(
            "sha256-" + createHash("sha256").update(bytes).digest("base64"),
          );
        }
        const settings = JSON.stringify({
          version: version.digest("hex"),
          files,
          integrity,
        });
        await writeFile(
          join(dir, "sw.js"),
          `const build = ${settings};\n${worker}`,
        );
      },
    },
  ],
});
