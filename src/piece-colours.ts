export const palette = [
  { label: "Deep blue", glyph: "◆", rgb: [49, 86, 141] },
  { label: "Sky blue", glyph: "≋", rgb: [101, 198, 228] },
  { label: "Leaf green", glyph: "▥", rgb: [103, 168, 88] },
  { label: "Sand", glyph: "⠿", rgb: [233, 213, 172] },
  { label: "Golden yellow", glyph: "✹", rgb: [250, 196, 71] },
  { label: "Coral orange", glyph: "▲", rgb: [236, 132, 83] },
  { label: "Rose pink", glyph: "✿", rgb: [207, 103, 126] },
  { label: "Slate", glyph: "✚", rgb: [83, 81, 93] },
] as const;

export function pieceColours(
  data: Uint8ClampedArray,
  columns: number,
  count: number,
) {
  const width = columns * 3;
  return Array.from({ length: count }, (_, piece) => {
    const start = 3 * (Math.floor(piece / columns) * width + (piece % columns));
    const votes = palette.map(() => 0);
    for (let row = 0; row < 3; row++) {
      for (let column = 0; column < 3; column++) {
        const at = 4 * (start + row * width + column);
        let closest = 0;
        let best = Infinity;
        palette.forEach(({ rgb: [r, g, b] }, index) => {
          const distance =
            2 * (data[at] - r) ** 2 +
            4 * (data[at + 1] - g) ** 2 +
            3 * (data[at + 2] - b) ** 2;
          if (distance >= best) return;
          best = distance;
          closest = index;
        });
        votes[closest]++;
      }
    }
    return votes.indexOf(Math.max(...votes));
  });
}
