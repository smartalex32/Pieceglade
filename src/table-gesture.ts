export const hitPadding = 12;
const touchLift = 24;
const edgeExclusion = 24;
const pickupDelay = 120;
const pickupDistance = 8;
// shortcut: uncalibrated on hardware, tune after physical resting-hand sessions (#69).
const restDelay = 250;
const restingTapLimit = 500;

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

function hasRoundIPadWebKitContact(event: PointerEvent) {
  if (event.width !== event.height) return false;
  const { userAgent, platform, maxTouchPoints } = navigator;
  return (
    userAgent.includes("AppleWebKit/") &&
    (userAgent.includes("Version/") || userAgent.includes("CriOS/")) &&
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
    !hasRoundIPadWebKitContact(event)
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
  "board" | "work" | "tray" | "resize" | "navigator" | "navigator-move";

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
  edgeSince?: number;
  edgeFrame?: number;
  restingSince?: number;
};

// Opt-in diagnostics for hardware sessions: open the page with ?touchlog.
// The log stays on screen and is never stored or sent.
const touchLog =
  typeof location !== "undefined" &&
  new URLSearchParams(location.search).has("touchlog");

// Where a touch last settled, and when.
type Contact = { anchor: TablePoint; since: number };

export function bindTableGesture(
  table: HTMLElement,
  actions: {
    changed?: () => void;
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
      scrollWhileCarrying?: (delta: TablePoint) => boolean;
      finish: () => void;
      start?: (area: NavigationArea, at: TablePoint) => void;
    };
    available: () => boolean;
    hit: (target: Element, at: TablePoint, alt?: boolean) => Hit | undefined;
    destination: (target: Element) => boolean;
    lift: (piece: number, extract?: boolean) => Carry;
    tap: (
      target: Element,
      at: TablePoint,
      piece?: number,
      extract?: boolean,
    ) => void;
    drop: (
      piece: number,
      at: TablePoint,
      target: Element | null,
      releasedOver: Element | null,
      extract?: boolean,
    ) => void;
  },
) {
  let gesture: Gesture | undefined;
  const navigation = actions.navigation;
  const touchContacts = new Map<number, Contact>();

  function track(event: PointerEvent) {
    touchContacts.set(event.pointerId, {
      anchor: point(event),
      since: performance.now(),
    });
  }

  function othersRestedBy(id: number, time: number) {
    return [...touchContacts].every(
      ([other, contact]) => other === id || contact.since <= time,
    );
  }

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
          if (
            now - current.edgeSince >= 600 &&
            !navigation!.scrollWhileCarrying?.(delta)
          )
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
    // Playroom has no pan or pinch, so a still touch that holds no piece must
    // not stop another finger from selecting, dragging or placing.
    const besideResting =
      !navigation &&
      touch &&
      touchContacts.size > 0 &&
      (!gesture ||
        (gesture.touch &&
          gesture.id !== event.pointerId &&
          !gesture.hit &&
          !gesture.carry)) &&
      actions.available() &&
      eligibleContact(event) &&
      othersRestedBy(event.pointerId, performance.now() - restDelay);
    // Drop a resting owner so that lifting it later cannot act as a tap.
    if (besideResting) cancel();
    if (gesture) {
      if (event.pointerId === gesture.id) return;
      if (gesture.touch && touch && eligibleContact(event)) {
        track(event);
        if (
          !gesture.carry &&
          !gesture.partner &&
          gesture.area !== "navigator" &&
          gesture.area !== "navigator-move"
        ) {
          if (gesture.area && navigation?.area(target) === gesture.area) {
            window.clearTimeout(gesture.timer);
            gesture.partner = { id: event.pointerId, last: point(event) };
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
      (touch ? touchContacts.size > 0 && !besideResting : !event.isPrimary) ||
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
    if (touch) track(event);
    gesture = {
      id: event.pointerId,
      touch,
      panOnly,
      start: at,
      last: at,
      hit,
      area,
      moved: false,
      restingSince: besideResting ? performance.now() : undefined,
    };
    if (area) navigation?.start?.(area, at);
    actions.changed?.();
    const current = gesture;
    document.addEventListener("keydown", cancelOnEscape);
    table.setPointerCapture(event.pointerId);
    if (hit)
      current.timer = window.setTimeout(() => pickUp(current), pickupDelay);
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
    if (current.moved) pickUp(current);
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
    const contact = touchContacts.get(event.pointerId);
    if (contact) {
      const at = point(event);
      if (
        Math.hypot(at.x - contact.anchor.x, at.y - contact.anchor.y) >=
        pickupDistance
      )
        track(event);
    }
    const current = gesture;
    if (!current) return;
    const partner = current.partner;
    if (!partner) {
      if (current.id === event.pointerId) update(current, event);
      return;
    }
    if (current.id !== event.pointerId && partner.id !== event.pointerId)
      return;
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
    const since = current.restingSince;
    // A tap beside a resting touch also needs that touch to stay still. One
    // that places rather than selects must be short.
    const deliberate =
      since === undefined ||
      (othersRestedBy(current.id, since) &&
        (!!current.hit || performance.now() - since < restingTapLimit));
    if (!current.moved && !current.panOnly) {
      if (target && deliberate) {
        const released = actions.hit(target, current.last);
        if (released?.piece === current.hit?.piece)
          actions.tap(
            target,
            current.last,
            current.hit?.piece,
            current.hit?.extract,
          );
      }
    } else if (current.hit && dropPoint) {
      actions.drop(
        current.hit.piece,
        dropPoint,
        dropTarget,
        target,
        current.hit.extract,
      );
    }
    if (current.carry) navigation?.finish();
  });
  for (const type of ["pointercancel", "lostpointercapture"] as const) {
    table.addEventListener(type, (event) => {
      touchContacts.delete(event.pointerId);
      if (
        gesture?.id === event.pointerId ||
        gesture?.partner?.id === event.pointerId
      )
        cancel();
    });
  }
  if (touchLog) logTouches();
  function logTouches() {
    const log = document.createElement("pre");
    log.setAttribute("aria-hidden", "true");
    log.className = "touch-log";
    table.append(log);
    const lines: string[] = [];
    // Bubbling after the handlers above, so each line shows the resulting state.
    for (const type of [
      "pointerdown",
      "pointerup",
      "pointercancel",
      "lostpointercapture",
    ] as const)
      table.addEventListener(type, (event) => {
        const target = event.target as Element;
        const on = target.closest("[data-piece]")
          ? "piece"
          : target.closest(".seeded-board")
            ? "board"
            : target.closest(".seeded-shelf")
              ? "tray"
              : "table";
        lines.push(
          `${Math.round(event.timeStamp)} ${type} #${event.pointerId} ${event.pointerType} ${on} ${Math.round(event.width)}x${Math.round(event.height)} ok=${eligibleContact(event) ? 1 : 0} owner=${gesture ? `#${gesture.id}${gesture.carry ? " carry" : gesture.hit ? " piece" : ""}` : "-"} tracked=${[...touchContacts.keys()].join(",") || "-"}`,
        );
        log.textContent = lines.slice(-16).join("\n");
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
