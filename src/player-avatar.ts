import { avatars, type Profile } from "./player-roster";

const avatarIcons = ["🦕", "🚀", "🐰", "🦊", "🐢", "🦋"];

export function avatar(name: Profile["avatar"]) {
  const index = avatars.indexOf(name);
  return `<span class="player-avatar avatar-${index}" aria-hidden="true">${avatarIcons[index]}</span>`;
}

export function avatarOptions(selected: Profile["avatar"]) {
  return `<fieldset><legend>Picture</legend><div class="avatar-options">
    ${avatars.map((name) => `<label><input type="radio" name="avatar" value="${name}" aria-label="${name}" ${name === selected ? "checked" : ""} />${avatar(name)}</label>`).join("")}
  </div></fieldset>`;
}
