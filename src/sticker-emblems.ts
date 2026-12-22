const emblems = new Map(
  Object.entries({
    // Long neck, round back and tail: reads as a dinosaur even at 16px.
    dinosaurs:
      '<path d="M2.5 17c3 0 4-1 5-3.5 1-2.7 3-4 5.5-4 1.3 0 2-.5 2-2V6c0-1.7 1.2-2.7 3-2.7s3.5 1 3.5 2.5-1.5 2-3 2v4.7c0 2.7-1.5 4.5-3.5 5V21h-2.5v-3h-3v3H7v-4.2c-1.2.8-2.8 1-4.5.2Z"/><circle cx="18.3" cy="5.6" r=".5"/>',
    space:
      '<path d="M12 2.5c3 2.2 4.5 5.3 4.5 8.8V16h-9v-4.7c0-3.5 1.5-6.6 4.5-8.8Z"/><circle cx="12" cy="9.5" r="1.8"/><path d="M7.5 12.5 4.5 15v4l3-2M16.5 12.5l3 2.5v4l-3-2M10 19v2.5M14 19v2.5"/>',
    "water-life":
      '<path d="M2.5 12c2.5-4 5.5-6 9-6 3 0 5.5 2 7 4.5L22 7v10l-3.5-3.5C17 16 14.5 18 11.5 18c-3.5 0-6.5-2-9-6Z"/><circle cx="7.5" cy="10.8" r=".7"/><path d="M11.5 9c1.3 2 1.3 4 0 6"/>',
    birds:
      '<path d="M15 5.5a3.5 3.5 0 0 1 3.5 3.5v1.5c0 5-3.5 8.5-8.5 8.5H3l4.5-4.5V11C8 7.5 11 5.5 15 5.5Z"/><path d="m18.3 7.8 3.2 1.400-3 1.3M8 14c3 1.5 6 0 6.5-3M11 19v2.5M14 18v3.5"/><circle cx="14.8" cy="8.8" r=".6"/>',
    garden:
      '<circle cx="12" cy="8" r="2"/><path d="M12 6c-1-4 5-4 3.7-.2C19.5 4.5 20.5 9.7 14 9c3 3.5-2 6-2 1-0 5-5 2.5-2-1-6.5.7-5.5-4.5-1.7-3.2C7 2 13 2 12 6Z"/><path d="M12 13v8.5M12 19c-4 0-5.5-2-5.5-4 3.5 0 5.5 1.5 5.5 4Zm0 0c4 0 5.5-2 5.5-4-3.5 0-5.5 1.5-5.5 4Z"/>',
    storybooks:
      '<path d="M12 6.5C9.5 4.5 6 4 2.5 5v14c3.5-1 7-.5 9.5 1.5 2.5-2 6-2.5 9.5-1.5V5C18 4 14.5 4.5 12 6.5Zm0 0v14"/><path d="M6 9.5c1.2 0 2.2.2 3 .6M6 13c1.2 0 2.2.2 3 .6M18 9.5c-1.2 0-2.2.2-3 .6M18 13c-1.2 0-2.2.2-3 .6"/>',
    landscapes:
      '<path d="m2 20 7-11 4 6 2.5-3.5L22 20Z"/><path d="m6.7 12.6 2.3 1.6 2.2-1.6"/><circle cx="17" cy="6" r="2.5"/>',
    architecture:
      '<path d="M2.5 21h19M4 18h16M6 18v-7M10 18v-7M14 18v-7M18 18v-7M3 11V9l9-6 9 6v2Z"/><circle cx="12" cy="7.8" r=".7"/>',
    "fine-art":
      '<path d="M12 3a9 9 0 1 0 0 18c1.5 0 2.2-.9 2.2-2 0-1.400-1.2-1.6-1.2-2.8s.9-1.7 2.2-1.7H18c2 0 3-1.3 3-3.3C21 6.6 17 3 12 3Z"/><circle cx="7.5" cy="12" r="1.2"/><circle cx="9.5" cy="7.5" r="1.2"/><circle cx="14.5" cy="7.2" r="1.2"/>',
    snow: '<path d="M12 2.5v19M3.8 7.2l16.400 9.6M3.8 16.8l16.400-9.6M9.5 4 12 6.5 14.5 4M9.5 20l2.5-2.5 2.5 2.5M3.5 10.5 7 9.5 6 6M18 18l-1-3.5 3.5-1M3.5 13.5 7 14.5 6 18M18 6l-1 3.5 3.5 1"/>',
    "on-the-water":
      '<path d="M11 3v12H4.5C6 10 8 6 11 3Zm2.5 3c3 2.5 5 5.5 6 9h-6ZM3 17.5h18L18.5 21h-13Z"/>',
    photography:
      '<path d="M3 8.5A2.5 2.5 0 0 1 5.5 6H7l1.7-2.5h6.6L17 6h1.5A2.5 2.5 0 0 1 21 8.5v9a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5Z"/><circle cx="12" cy="13" r="4"/><circle cx="17.8" cy="9.2" r=".5"/>',
  }),
);

export function emblem(id: string, size: number) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${emblems.get(id) ?? ""}</svg>`;
}
