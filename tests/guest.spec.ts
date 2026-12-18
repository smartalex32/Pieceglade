import { expect, test } from "@playwright/test";

test("a guest solves a puzzle by drag and tap, then plays again", async ({
  page,
  isMobile,
}) => {
  await page.goto("/");
  await expect(page.getByText("Pieceglade", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Just play" }).click();

  const progress = page.getByRole("status");
  const board = page.getByRole("group", { name: "Puzzle board" });
  const boardBox = (await board.boundingBox())!;
  expect(boardBox.width / boardBox.height).toBeCloseTo(4 / 3, 1);
  await expect(progress).toHaveText("0 of 4 pieces placed");

  const piece = (name: string) =>
    page.getByRole("button", { name: `${name} piece`, exact: true });
  const space = (name: string) =>
    board.getByRole("button", { name: `${name} space` });

  const tap = (target: ReturnType<typeof piece>) =>
    isMobile ? target.tap() : target.click();

  await tap(piece("Top left"));
  await tap(space("Top right"));
  await expect(progress).toHaveText("0 of 4 pieces placed");

  await piece("Top left").dragTo(space("Bottom left"));
  await expect(progress).toHaveText("0 of 4 pieces placed");
  await piece("Top left").dragTo(space("Top left"));
  await expect(progress).toHaveText("1 of 4 pieces placed");
  await expect(piece("Top left")).toHaveCount(0);

  for (const name of ["Top right", "Bottom left", "Bottom right"]) {
    await tap(piece(name));
    await tap(space(name));
  }

  await expect(
    page.getByRole("heading", { name: "You did it!" }),
  ).toBeVisible();
  await expect(page.getByRole("img", { name: "Dino Valley" })).toHaveCount(1);
  await page.getByRole("button", { name: "Again" }).click();
  await expect(progress).toHaveText("0 of 4 pieces placed");
  await expect(
    page.getByRole("group", { name: "Loose pieces" }).getByRole("button"),
  ).toHaveCount(4);
});
