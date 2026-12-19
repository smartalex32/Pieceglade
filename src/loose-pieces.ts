export const shelfCapacity = 8;

export function mixLooseOrder(
  order: readonly number[],
  placed: ReadonlySet<number>,
) {
  const loose = order.filter((piece) => !placed.has(piece));
  if (loose.length < 2) return;
  const mixed = [...loose];
  const random = crypto.getRandomValues(new Uint32Array(loose.length));
  for (let index = mixed.length - 1; index > 0; index--) {
    const swap = random[index] % (index + 1);
    [mixed[index], mixed[swap]] = [mixed[swap], mixed[index]];
  }
  // A player pressing Mix up should always see a change.
  if (
    mixed
      .slice(0, shelfCapacity)
      .every((piece, index) => piece === loose[index])
  ) {
    mixed.push(mixed.shift()!);
  }
  let index = 0;
  return order.map((piece) => (placed.has(piece) ? piece : mixed[index++]));
}

export function mixUpButton(looseCount: number) {
  return `<button class="secondary mix-up" type="button" ${looseCount < 2 ? "disabled" : ""}>Mix up</button>`;
}
