export const hitPadding = 12;
const touchLift = 24;
const edgeExclusion = 24;
const pickupDelay = 120;
const pickupDistance = 8;

export type TablePoint = { x: number; y: number };

function point(event: PointerEvent): TablePoint {
  return { x: event.clientX, y: event.clientY };
}

function distanceTo(point: TablePoint, box: DOMRect) {
  return Math.hypot(
    Math.max(box.left - point.x, 0, point.x - box.right),
    Math.max(box.top - point.y, 0, point.y - box.bottom),
  );
}

function eligibleContact(event: PointerEvent) {
  if (event.button !== 0) return false;
  if (event.pointerType !== "touch") return true;
  // Provisional palm heuristic. Contact sizes depend on the device and browser.
  if (
    Math.min(event.width, event.height) >= 28 ||
    Math.max(event.width, event.height) >= 44
  )
    return false;
  const viewport = window.visualViewport;
  const x = event.clientX - (viewport?.offsetLeft ?? 0);
  const y = event.clientY - (viewport?.offsetTop ?? 0);
  return (
    x >= edgeExclusion &&
    y >= edgeExclusion &&
    x <= (viewport?.width ?? window.innerWidth) - edgeExclusion &&
    y <= (viewport?.height ?? window.innerHeight) - edgeExclusion
  );
}

type Hit = { piece: number; offset?: TablePoint };

type Carry = { canvas: HTMLCanvasElement; restore: () => void };

type Gesture = {
  id: number;
  touch: boolean;
  start: TablePoint;
  last: TablePoint;
  hit?: Hit;
  timer?: number;
  carry?: Carry;
  moved: boolean;
};

export function bindTableGesture(
  table: HTMLElement,
  actions: {
    changed?: () => void;
    available: () => boolean;
    hit: (target: Element, at: TablePoint) => Hit | undefined;
    destination: (target: Element) => boolean;
    lift: (piece: number) => Carry;
    tap: (target: Element, at: TablePoint, piece?: number) => void;
    drop: (piece: number, at: TablePoint) => void;
  },
) {
  let gesture: Gesture | undefined;
  const touchContacts = new Set<number>();

  function carriedPoint(current: Gesture) {
    return {
      x: current.last.x - (current.hit?.offset?.x ?? 0),
      y:
        current.last.y -
        (current.hit?.offset?.y ?? 0) -
        (current.touch ? touchLift : 0),
    };
  }

  function moveProxy(current: Gesture) {
    const at = carriedPoint(current);
    current.carry!.canvas.style.left = `${at.x}px`;
    current.carry!.canvas.style.top = `${at.y}px`;
  }

  function pickUp(current: Gesture) {
    if (
      !current.hit ||
      current.carry ||
      !table.isConnected ||
      !actions.available()
    )
      return;
    window.clearTimeout(current.timer);
    current.carry = actions.lift(current.hit.piece);
    const proxy = current.carry.canvas;
    proxy.className = "held-piece seeded-held-piece";
    proxy.setAttribute("aria-hidden", "true");
    moveProxy(current);
    table.append(proxy);
  }

  function cancel() {
    const current = gesture;
    if (!current) return;
    gesture = undefined;
    document.removeEventListener("keydown", cancelOnEscape);
    window.clearTimeout(current.timer);
    current.carry?.canvas.remove();
    current.carry?.restore();
    actions.changed?.();
  }

  function cancelOnEscape(event: KeyboardEvent) {
    if (event.key === "Escape") cancel();
  }

  table.addEventListener("pointerdown", (event) => {
    const target = event.target as Element;
    const touch = event.pointerType === "touch";
    if (gesture) {
      if (event.pointerId === gesture.id) return;
      if (gesture.touch && touch && eligibleContact(event)) {
        touchContacts.add(event.pointerId);
        if (!gesture.carry) cancel();
      }
      // The fixed table has no camera. Additional contacts perform no table action.
      event.preventDefault();
      table.setPointerCapture(event.pointerId);
      return;
    }
    if (
      !eligibleContact(event) ||
      (touch ? touchContacts.size > 0 : !event.isPrimary) ||
      !actions.available()
    )
      return;
    const at = point(event);
    const hit = actions.hit(target, at);
    if (!hit && !actions.destination(target)) return;
    if (touch) touchContacts.add(event.pointerId);
    gesture = {
      id: event.pointerId,
      touch,
      start: at,
      last: at,
      hit,
      moved: false,
    };
    actions.changed?.();
    const current = gesture;
    document.addEventListener("keydown", cancelOnEscape);
    table.setPointerCapture(event.pointerId);
    if (hit)
      current.timer = window.setTimeout(() => pickUp(current), pickupDelay);
  });

  function update(current: Gesture, event: PointerEvent) {
    current.last = point(event);
    current.moved ||=
      Math.hypot(
        current.last.x - current.start.x,
        current.last.y - current.start.y,
      ) >= pickupDistance;
    if (current.moved) pickUp(current);
    if (current.carry) moveProxy(current);
  }

  table.addEventListener("pointermove", (event) => {
    if (gesture?.id === event.pointerId) update(gesture, event);
  });
  table.addEventListener("pointerup", (event) => {
    touchContacts.delete(event.pointerId);
    const current = gesture;
    if (current?.id !== event.pointerId) return;
    update(current, event);
    cancel();
    const target = document.elementFromPoint(current.last.x, current.last.y);
    if (!current.moved) {
      if (!target) return;
      const released = actions.hit(target, current.last);
      if (released?.piece === current.hit?.piece)
        actions.tap(target, current.last, current.hit?.piece);
    } else if (current.hit && current.carry) {
      actions.drop(current.hit.piece, carriedPoint(current));
    }
  });
  for (const type of ["pointercancel", "lostpointercapture"] as const) {
    table.addEventListener(type, (event) => {
      touchContacts.delete(event.pointerId);
      if (gesture?.id === event.pointerId) cancel();
    });
  }
  table.addEventListener("contextmenu", (event) => {
    if (gesture?.hit) event.preventDefault();
  });
  return { cancel, active: () => gesture !== undefined };
}

export function shelfHit(shelf: HTMLElement, target: Element, at: TablePoint) {
  const direct = target.closest<HTMLButtonElement>("[data-piece]");
  if (direct && shelf.contains(direct)) return direct;
  if (!target.closest(".seeded-shelf-pieces")) return undefined;
  let nearest: HTMLButtonElement | undefined;
  let best = hitPadding;
  for (const piece of shelf.querySelectorAll<HTMLButtonElement>(
    "[data-piece]",
  )) {
    const box = piece.getBoundingClientRect();
    if (!box.width || !box.height) continue;
    const distance = distanceTo(at, box);
    if (distance > best || (distance === best && nearest)) continue;
    nearest = piece;
    best = distance;
  }
  return nearest;
}
