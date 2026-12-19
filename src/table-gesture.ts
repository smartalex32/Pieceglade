export const hitPadding = 12;
const touchLift = 24;
const edgeExclusion = 24;
const pickupDelay = 120;
const pickupDistance = 8;
const twoFingerTapDuration = 220;
const traySwipeDistance = 32;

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

function hasRoundIPadSafariContact(event: PointerEvent) {
  if (event.width !== event.height) return false;
  const { userAgent, platform, maxTouchPoints } = navigator;
  return (
    userAgent.includes("AppleWebKit/") &&
    userAgent.includes("Version/") &&
    userAgent.includes("Safari/") &&
    (userAgent.includes("iPad") ||
      (platform === "MacIntel" && maxTouchPoints > 1))
  );
}

function eligibleContact(event: PointerEvent) {
  if (event.button !== 0) return false;
  if (event.pointerType !== "touch") return true;
  // Provisional palm heuristic. Contact sizes depend on the device and browser.
  // iPad WebKit can project one radius onto both axes. A normal tap measured 77.25 px.
  if (
    (Math.min(event.width, event.height) >= 28 ||
      Math.max(event.width, event.height) >= 44) &&
    !hasRoundIPadSafariContact(event)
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

export type NavigationArea =
  | "board"
  | "work"
  | "tray"
  | "resize"
  | "navigator"
  | "navigator-move"
  | "focus-tray";

type Hit = {
  piece: number;
  offset?: TablePoint;
  fixed?: boolean;
  extract?: boolean;
};

type Carry = { canvas: HTMLCanvasElement; restore: () => void };

type Gesture = {
  id: number;
  touch: boolean;
  panOnly: boolean;
  start: TablePoint;
  last: TablePoint;
  hit?: Hit;
  timer?: number;
  carry?: Carry;
  moved: boolean;
  area?: NavigationArea;
  partner?: { id: number; last: TablePoint };
  tapStarted?: number;
  twoFingerTap?: { start: TablePoint; released?: number };
  additive: boolean;
  loop?: TablePoint[];
  startLoop?: boolean;
  edgeSince?: number;
  edgeFrame?: number;
};

export function bindTableGesture(
  table: HTMLElement,
  actions: {
    changed?: () => void;
    twoFingerTap?: {
      eligible: (target: Element) => boolean;
      finish: () => void;
    };
    swipeTray?: (open: boolean) => void;
    proxyMoved?: (canvas?: HTMLCanvasElement) => void;
    navigation?: {
      area: (target: Element) => NavigationArea | undefined;
      move: (
        area: NavigationArea,
        delta: TablePoint,
        scale: number,
        at: TablePoint,
      ) => void;
      edge: (at: TablePoint) => TablePoint | undefined;
      finish: () => void;
      start?: (area: NavigationArea, at: TablePoint) => void;
    };
    loop?: {
      eligible: (target: Element, touch: boolean) => boolean;
      preview: (points?: readonly TablePoint[]) => void;
      finish: (points: readonly TablePoint[], additive: boolean) => void;
    };
    available: () => boolean;
    hit: (target: Element, at: TablePoint, alt?: boolean) => Hit | undefined;
    destination: (target: Element) => boolean;
    lift: (piece: number, extract?: boolean) => Carry;
    tap: (
      target: Element,
      at: TablePoint,
      piece?: number,
      additive?: boolean,
      extract?: boolean,
    ) => void;
    drop: (
      piece: number,
      at: TablePoint,
      target: Element | null,
      extract?: boolean,
    ) => void;
  },
) {
  let gesture: Gesture | undefined;
  const navigation = actions.navigation;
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
    actions.proxyMoved?.(current.carry!.canvas);
  }

  function pickUp(current: Gesture) {
    if (
      !current.hit ||
      current.hit.fixed ||
      current.additive ||
      current.loop ||
      current.carry ||
      !table.isConnected ||
      !actions.available()
    )
      return;
    window.clearTimeout(current.timer);
    current.carry = actions.lift(current.hit.piece, current.hit.extract);
    const proxy = current.carry.canvas;
    proxy.className = "held-piece seeded-held-piece";
    proxy.setAttribute("aria-hidden", "true");
    table.append(proxy);
    moveProxy(current);
    if (navigation) {
      function scroll(now: number) {
        if (gesture !== current || !table.isConnected) return;
        const delta = navigation!.edge(current.last);
        if (!delta) current.edgeSince = undefined;
        else {
          current.edgeSince ??= now;
          if (now - current.edgeSince >= 600)
            navigation!.move("board", delta, 1, current.last);
        }
        current.edgeFrame = requestAnimationFrame(scroll);
      }
      current.edgeFrame = requestAnimationFrame(scroll);
    }
  }

  function cancel(saveView = true) {
    const current = gesture;
    if (!current) return;
    gesture = undefined;
    document.removeEventListener("keydown", cancelOnEscape);
    window.clearTimeout(current.timer);
    if (current.edgeFrame !== undefined)
      cancelAnimationFrame(current.edgeFrame);
    if (current.loop) actions.loop?.preview();
    current.carry?.canvas.remove();
    if (current.carry) actions.proxyMoved?.();
    current.carry?.restore();
    actions.changed?.();
    if (saveView) navigation?.finish();
  }

  function cancelOnEscape(event: KeyboardEvent) {
    if (event.key === "Escape") cancel();
  }

  let spaceHeld = false;
  let spacePan = false;
  if (navigation) {
    const keys = new AbortController();
    const { signal } = keys;
    const resetSpace = () => {
      spaceHeld = spacePan = false;
    };
    document.addEventListener(
      "keydown",
      (event) => {
        const target = event.target;
        if (
          event.code !== "Space" ||
          event.repeat ||
          event.defaultPrevented ||
          event.ctrlKey ||
          event.metaKey ||
          event.altKey ||
          !(target instanceof Element) ||
          (target !== document.body && !table.contains(target)) ||
          target.closest("input, select, textarea, [contenteditable]") ||
          document.querySelector("dialog[open]") ||
          !actions.available()
        )
          return;
        spaceHeld = true;
        if (target === document.body) event.preventDefault();
      },
      { signal },
    );
    document.addEventListener(
      "keyup",
      (event) => {
        if (event.code !== "Space") return;
        if (spacePan) event.preventDefault();
        resetSpace();
      },
      { signal },
    );
    window.addEventListener("blur", resetSpace, { signal });
    table.addEventListener(
      "focusout",
      (event) => {
        if (
          !(event.relatedTarget instanceof Node) ||
          !table.contains(event.relatedTarget)
        )
          resetSpace();
      },
      { signal },
    );
    const removal = new MutationObserver(() => {
      if (table.isConnected) return;
      keys.abort();
      removal.disconnect();
    });
    removal.observe(table.parentElement!, { childList: true });
  }

  table.addEventListener("pointerdown", (event) => {
    const target = event.target as Element;
    const touch = event.pointerType === "touch";
    if (gesture) {
      if (event.pointerId === gesture.id) return;
      if (gesture.touch && touch && eligibleContact(event)) {
        touchContacts.add(event.pointerId);
        if (gesture.partner) gesture.twoFingerTap = undefined;
        if (
          !gesture.carry &&
          !gesture.loop &&
          !gesture.partner &&
          gesture.area !== "navigator" &&
          gesture.area !== "navigator-move" &&
          gesture.area !== "focus-tray"
        ) {
          const twoFingerTap =
            !gesture.moved &&
            touchContacts.size === 2 &&
            gesture.tapStarted !== undefined &&
            performance.now() - gesture.tapStarted <= 80 &&
            actions.twoFingerTap?.eligible(target);
          if (
            twoFingerTap ||
            (gesture.area && navigation?.area(target) === gesture.area)
          ) {
            window.clearTimeout(gesture.timer);
            gesture.partner = { id: event.pointerId, last: point(event) };
            if (twoFingerTap) gesture.twoFingerTap = { start: point(event) };
            gesture.hit = undefined;
            gesture.moved = true;
          } else if (!navigation) cancel();
        }
      }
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
    const area = navigation?.area(target);
    const panOnly =
      !touch &&
      spaceHeld &&
      (area === "board" || area === "work") &&
      !document.querySelector("dialog[open]");
    const hit = panOnly ? undefined : actions.hit(target, at, event.altKey);
    if (panOnly) {
      spacePan = true;
      event.preventDefault();
    }
    if (!hit && !area && !actions.destination(target)) return;
    if (touch) touchContacts.add(event.pointerId);
    gesture = {
      id: event.pointerId,
      touch,
      panOnly,
      start: at,
      last: at,
      hit,
      area,
      moved: false,
      tapStarted:
        touch && actions.twoFingerTap?.eligible(target)
          ? performance.now()
          : undefined,
      additive:
        !!actions.loop && (event.shiftKey || event.metaKey || event.ctrlKey),
      startLoop: !panOnly && !hit && actions.loop?.eligible(target, touch),
    };
    if (area) navigation?.start?.(area, at);
    actions.changed?.();
    const current = gesture;
    document.addEventListener("keydown", cancelOnEscape);
    table.setPointerCapture(event.pointerId);
    if (hit)
      current.timer = window.setTimeout(() => pickUp(current), pickupDelay);
    else if (touch && current.startLoop)
      current.timer = window.setTimeout(() => {
        current.loop = [current.start];
        actions.loop?.preview(current.loop);
      }, 350);
  });

  function update(current: Gesture, event: PointerEvent) {
    const before =
      !current.moved &&
      (current.area === "navigator" || current.area === "navigator-move")
        ? current.start
        : current.last;
    current.last = point(event);
    current.moved ||=
      Math.hypot(
        current.last.x - current.start.x,
        current.last.y - current.start.y,
      ) >= pickupDistance;
    if (current.moved && current.startLoop && !current.touch)
      current.loop ??= [current.start];
    if (current.loop) {
      if (
        Math.hypot(current.last.x - before.x, current.last.y - before.y) >= 1
      ) {
        current.loop.push(current.last);
        actions.loop?.preview(current.loop);
      }
      return;
    }
    if (current.moved) {
      if (current.startLoop) window.clearTimeout(current.timer);
      pickUp(current);
    }
    if (current.carry) moveProxy(current);
    else if (
      current.moved &&
      current.area &&
      (!current.hit || current.hit.fixed) &&
      !current.partner
    )
      navigation?.move(
        current.area,
        { x: current.last.x - before.x, y: current.last.y - before.y },
        1,
        before,
      );
  }

  table.addEventListener("pointermove", (event) => {
    const current = gesture;
    if (!current) return;
    const partner = current.partner;
    if (!partner) {
      if (current.id === event.pointerId) update(current, event);
      return;
    }
    if (current.id !== event.pointerId && partner.id !== event.pointerId)
      return;
    if (current.twoFingerTap?.released !== undefined) return;
    if (current.twoFingerTap) {
      const start =
        current.id === event.pointerId
          ? current.start
          : current.twoFingerTap.start;
      const at = point(event);
      if (Math.hypot(at.x - start.x, at.y - start.y) < pickupDistance) return;
      current.twoFingerTap = undefined;
    }
    if (!current.area) return;
    const middle = () => ({
      x: (current.last.x + partner.last.x) / 2,
      y: (current.last.y + partner.last.y) / 2,
    });
    const distance = () =>
      Math.hypot(
        current.last.x - partner.last.x,
        current.last.y - partner.last.y,
      );
    const before = middle();
    const span = distance();
    if (current.id === event.pointerId) current.last = point(event);
    else partner.last = point(event);
    const after = middle();
    navigation?.move(
      current.area!,
      { x: after.x - before.x, y: after.y - before.y },
      span > 0 ? distance() / span : 1,
      before,
    );
  });
  table.addEventListener("pointerup", (event) => {
    touchContacts.delete(event.pointerId);
    const current = gesture;
    if (
      current?.partner &&
      (current.id === event.pointerId || current.partner.id === event.pointerId)
    ) {
      const tap = current.twoFingerTap;
      if (tap) {
        const start =
          current.id === event.pointerId ? current.start : tap.start;
        const at = point(event);
        if (
          performance.now() - current.tapStarted! <= twoFingerTapDuration &&
          Math.hypot(at.x - start.x, at.y - start.y) < pickupDistance
        ) {
          if (tap.released === undefined) {
            tap.released = event.pointerId;
            return;
          }
          cancel();
          actions.twoFingerTap?.finish();
          return;
        }
      }
      cancel();
      return;
    }
    if (current?.id !== event.pointerId) return;
    update(current, event);
    const dropPoint = current.carry ? carriedPoint(current) : undefined;
    // The navigator can reappear over the drop point when carry cleanup runs.
    const dropTarget = dropPoint
      ? document.elementFromPoint(dropPoint.x, dropPoint.y)
      : null;
    cancel(!current.carry);
    const target = document.elementFromPoint(current.last.x, current.last.y);
    if (current.area === "focus-tray" && current.touch && current.moved) {
      const dx = current.last.x - current.start.x;
      const dy = current.last.y - current.start.y;
      if (Math.abs(dy) >= traySwipeDistance && Math.abs(dy) > Math.abs(dx))
        actions.swipeTray?.(dy < 0);
    } else if (current.loop) {
      if (current.loop.length >= 3)
        actions.loop?.finish(current.loop, current.additive);
    } else if (!current.moved && !current.panOnly) {
      if (target) {
        const released = actions.hit(target, current.last);
        if (released?.piece === current.hit?.piece)
          actions.tap(
            target,
            current.last,
            current.hit?.piece,
            current.additive,
            current.hit?.extract,
          );
      }
    } else if (current.hit && dropPoint) {
      actions.drop(
        current.hit.piece,
        dropPoint,
        dropTarget,
        current.hit.extract,
      );
    }
    if (current.carry) navigation?.finish();
  });
  for (const type of ["pointercancel", "lostpointercapture"] as const) {
    table.addEventListener(type, (event) => {
      touchContacts.delete(event.pointerId);
      if (gesture?.twoFingerTap?.released === event.pointerId) return;
      if (
        gesture?.id === event.pointerId ||
        gesture?.partner?.id === event.pointerId
      )
        cancel();
    });
  }
  table.addEventListener("contextmenu", (event) => {
    if (gesture?.hit || gesture?.startLoop) event.preventDefault();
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
