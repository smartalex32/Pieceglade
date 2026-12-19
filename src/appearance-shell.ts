import { resolveLook, type Look } from "./appearance";

export type Destination = 0 | 1 | 2 | 3;

export const homeIcon = '<path d="m3 11 9-8 9 8M5 10v10h5v-6h4v6h5V10"/>';
export const pictureIcon =
  '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="8" r="1.5"/><path d="m4 17 5-5 3 3 4-5 5 7"/>';

const icons = [
  homeIcon,
  pictureIcon,
  '<rect x="3" y="5" width="18" height="15" rx="3"/><path d="M12 9v7m-3.5-3.5h7"/>',
  '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9Z"/>',
];
const person =
  '<circle cx="12" cy="8" r="3.5"/><path d="M4 21v-2a8 6 0 0 1 16 0v2"/>';

export function navigation(look: Look, active: Destination | null) {
  const { destinations } = resolveLook(look);
  return `<nav class="appearance-nav" aria-label="Main navigation">
    <img class="nav-mark" src="/icons/pieceglade-180.png" width="44" height="44" alt="Pieceglade" />
    ${destinations
      .map(
        (
          label,
          index,
        ) => `<button type="button" data-destination="${index}" ${index === active ? 'aria-current="page"' : ""}>
      <svg aria-hidden="true" viewBox="0 0 24 24">${index === 3 && look.appearance === "classic" ? person : icons[index]}</svg>
      <span>${label}</span>
    </button>`,
      )
      .join("")}
  </nav>`;
}
