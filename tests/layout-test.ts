import { test as base, type BrowserContext } from "@playwright/test";
import { minimumPlayWidth } from "../src/orientation";

export * from "@playwright/test";

// Gameplay suites exercise the underlying responsive layouts at compact sizes.
// orientation.spec.ts uses the original fixture to test the real width gate.
export async function allowCompactLayout(context: BrowserContext) {
  await context.addInitScript((gateQuery) => {
    const matchMedia = window.matchMedia.bind(window);
    window.matchMedia = (query) =>
      matchMedia(query === gateQuery ? "not all" : query);
  }, minimumPlayWidth);
}

export const test = base.extend({
  context: async ({ context }, use) => {
    await allowCompactLayout(context);
    await use(context);
  },
});
