import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { defineConfig, type UserConfig } from "vite";
import pictureLists from "./src/picture-lists";

const digest = (bytes: Buffer) =>
  "sha256-" + createHash("sha256").update(bytes).digest("base64");

async function collectionManifest() {
  return Object.fromEntries(
    await Promise.all(
      Object.entries(pictureLists).map(async ([id, pictures]) => {
        const files = await Promise.all(
          pictures
            .filter(([picture]) => picture !== "dino-valley-1")
            .flatMap(([picture]) => [picture, `${picture}-thumb`])
            .map(async (picture) => {
              const path = `/pictures/${picture}.webp`;
              const bytes = await readFile(
                new URL(`./public${path}`, import.meta.url),
              );
              return { path, bytes: bytes.length, integrity: digest(bytes) };
            }),
        );
        const revision = createHash("sha256")
          .update(JSON.stringify(files))
          .digest("hex");
        return [id, { files, revision }] as const;
      }),
    ),
  );
}

const installFiles = [
  "manifest.webmanifest",
  "icons/pieceglade-180.png",
  "icons/pieceglade-192.png",
  "icons/pieceglade-512.png",
  "icons/pieceglade-wave-16.png",
  "icons/pieceglade-wave-32.png",
  "icons/pieceglade-wave-180.png",
  "icons/pieceglade-wave-192.png",
  "icons/pieceglade-wave-512.png",
];

export default defineConfig(async (): Promise<UserConfig> => {
  const collections = await collectionManifest();
  return {
    define: {
      __COLLECTION_SIZES__: JSON.stringify(
        Object.fromEntries(
          Object.entries(collections).map(([id, { files }]) => [
            id,
            files.reduce((total, file) => total + file.bytes, 0),
          ]),
        ),
      ),
    },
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
            integrity.push(digest(bytes));
          }
          const settings = JSON.stringify({
            version: version.digest("hex"),
            files,
            integrity,
            collections,
          });
          await writeFile(
            join(dir, "sw.js"),
            `const build = ${settings};\n${worker}`,
          );
        },
      },
    ],
  };
});
