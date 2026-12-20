const emblems = new Map(
  Object.entries({
    dinosaurs:
      '<path d="M4 18c0-6 4-9 8-9h2c1-3 3-5 6-5v3c-1 0-2 1-2 2v3c0 4-2 6-5 6M7 18v2M12 17v3"/><circle cx="18.5" cy="6" r=".6"/>',
    space:
      '<circle cx="12" cy="12" r="5"/><ellipse cx="12" cy="12" rx="10" ry="3.2" transform="rotate(-20 12 12)"/>',
    "water-life":
      '<path d="M3 12c3-4 7-5 11-3l4-3v12l-4-3c-4 2-8 1-11-3z"/><circle cx="8" cy="11" r=".6"/>',
    birds:
      '<path d="M4 15c3 3 8 3 11 0l5-6-4 1c0-3-2-5-5-5-2 0-4 2-4 4v2L4 15z"/><circle cx="10" cy="7.5" r=".6"/>',
    garden:
      '<circle cx="12" cy="9" r="2.4"/><path d="M12 4.5a2.5 2.5 0 0 1 0 0M12 11.5V21M12 17c-3 0-5-2-5-4 3 0 5 2 5 4zM9.6 7.4 8 6M14.4 7.4 16 6M9.6 10.6 8 12M14.4 10.6 16 12M12 6.6V4.5"/>',
    storybooks:
      '<path d="M4 20V9l3 2V6l5-3 5 3v5l3-2v11z"/><path d="M10 20v-4a2 2 0 0 1 4 0v4"/>',
    landscapes:
      '<path d="M2 19 9 8l4 6 3-4 6 9z"/><circle cx="17" cy="6" r="2"/>',
    architecture:
      '<path d="M3 20h18M5 20V10M10 20V10M14 20V10M19 20V10M3 9l9-5 9 5z"/>',
    "fine-art":
      '<path d="M12 3a9 9 0 1 0 0 18c1.5 0 2-1 2-2s-1-1.5-1-2.5 1-1.5 2-1.5h2a4 4 0 0 0 4-4c0-4.5-4-8-9-8z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="15" cy="7.5" r="1"/>',
    snow: '<path d="M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7M9 4l3 3 3-3M9 20l3-3 3 3"/>',
    "on-the-water":
      '<path d="M12 3v13M12 4l7 11h-7M12 7l-5 8h5M3 18c2 2 4 2 6 0 2 2 4 2 6 0 2 2 4 2 6 0"/>',
    photography:
      '<rect x="3" y="7" width="18" height="13" rx="3"/><circle cx="12" cy="13.5" r="3.5"/><path d="M8 7l2-3h4l2 3"/>',
  }),
);

export function emblem(id: string, size: number) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${emblems.get(id) ?? ""}</svg>`;
}
