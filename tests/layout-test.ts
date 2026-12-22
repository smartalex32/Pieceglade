import { test as base } from "@playwright/test";
import { minimumPlayWidth } from "../src/orientation";

export * from "@playwright/test";

// Gameplay suites exercise the underlying responsive layouts at compact sizes.
// orientation.spec.ts uses the original fixture to test the real width gate.
export const test = base.extend({
  context: async ({ context }, use) => {
    await context.addInitScript((gateQuery) => {
      const matchMedia = window.matchMedia.bind(window);
      window.matchMedia = (query) =>
        matchMedia(query === gateQuery ? "not all" : query);
    }, minimumPlayWidth);
    await use(context);
  },
});
