const hitPadding = 12;
const touchLift = 24;
const edgeExclusion = 24;
const pickupDelay = 120;
const pickupDistance = 8;

type Point = { x: number; y: number };

function point(event: PointerEvent): Point {
  return { x: event.clientX, y: event.clientY };
}

function distanceTo(point: Point, box: DOMRect) {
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

type Gesture = {
  id: number;
  touch: boolean;
  start: Point;
  last: Point;
  piece?: HTMLButtonElement;
  timer?: number;
  proxy?: HTMLCanvasElement;
  moved: boolean;
};

export function bindTableGesture(
  table: HTMLElement,
  board: HTMLButtonElement,
  shelf: HTMLElement,
  pieces: HTMLButtonElement[],
  actions: {
    select: (piece: HTMLButtonElement) => void;
    tap: (point: Point) => void;
    drop: (piece: HTMLButtonElement, point: Point) => void;
  },
) {
  let gesture: Gesture | undefined;
  const touchContacts = new Set<number>();

  function pieceAt(target: Element, at: Point) {
    const direct = target.closest<HTMLButtonElement>("[data-piece]");
    if (direct) return direct;
    if (!target.closest(".seeded-shelf-pieces")) return undefined;
    let nearest: HTMLButtonElement | undefined;
    let best = hitPadding;
    for (const piece of pieces) {
      const box = piece.getBoundingClientRect();
      if (!box.width || !box.height) continue;
      const distance = distanceTo(at, box);
      if (distance > best || (distance === best && nearest)) continue;
      nearest = piece;
      best = distance;
    }
    return nearest;
  }

  function carriedPoint(current: Gesture) {
    return {
      x: current.last.x,
      y: current.last.y - (current.touch ? touchLift : 0),
    };
  }

  function moveProxy(current: Gesture) {
    const at = carriedPoint(current);
    current.proxy!.style.left = `${at.x}px`;
    current.proxy!.style.top = `${at.y}px`;
  }

  function pickUp(current: Gesture) {
    if (!current.piece || current.proxy || !table.isConnected) return;
    window.clearTimeout(current.timer);
    const source = current.piece.querySelector("canvas")!;
    const proxy = document.createElement("canvas");
    proxy.width = source.width;
    proxy.height = source.height;
    proxy.getContext("2d")!.drawImage(source, 0, 0);
    proxy.style.width = `${(board.clientWidth * source.width) / board.querySelector("canvas")!.width}px`;
    proxy.className = "held-piece seeded-held-piece";
    proxy.setAttribute("aria-hidden", "true");
    current.proxy = proxy;
    current.piece.classList.add("carrying");
    moveProxy(current);
    table.append(proxy);
  }

  function cancel() {
    const current = gesture;
    if (!current) return;
    gesture = undefined;
    window.clearTimeout(current.timer);
    current.proxy?.remove();
    current.piece?.classList.remove("carrying");
  }

  table.addEventListener("pointerdown", (event) => {
    const target = event.target as Element;
    const touch = event.pointerType === "touch";
    if (gesture) {
      if (event.pointerId === gesture.id) return;
      if (gesture.touch && touch && eligibleContact(event)) {
        touchContacts.add(event.pointerId);
        if (!gesture.proxy) cancel();
      }
      // The fixed table has no camera. Additional contacts perform no table action.
      event.preventDefault();
      table.setPointerCapture(event.pointerId);
      return;
    }
    if (
      !eligibleContact(event) ||
      (touch ? touchContacts.size > 0 : !event.isPrimary) ||
      board.disabled
    )
      return;
    const at = point(event);
    const onBoard = board.contains(target);
    const piece = onBoard ? undefined : pieceAt(target, at);
    if (!piece && !onBoard) return;
    if (touch) touchContacts.add(event.pointerId);
    gesture = {
      id: event.pointerId,
      touch,
      start: at,
      last: at,
      piece,
      moved: false,
    };
    const current = gesture;
    table.setPointerCapture(event.pointerId);
    if (piece)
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
    if (current.proxy) moveProxy(current);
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
    if (current.piece) {
      const releasedOnPiece =
        distanceTo(current.last, current.piece.getBoundingClientRect()) <=
        hitPadding;
      if (!current.moved && releasedOnPiece) actions.select(current.piece);
      else if (current.proxy)
        actions.drop(current.piece, carriedPoint(current));
    } else if (!current.moved) {
      actions.tap(current.last);
    }
  });
  for (const type of ["pointercancel", "lostpointercapture"] as const) {
    table.addEventListener(type, (event) => {
      touchContacts.delete(event.pointerId);
      if (gesture?.id === event.pointerId) cancel();
    });
  }
  shelf.addEventListener("contextmenu", (event) => {
    if (gesture?.piece) event.preventDefault();
  });
  return cancel;
}
