/** Shared page lock for portaled dialogs. Only the top dialog is interactive. */
export function createModalLock<T extends { inert: boolean }>(
  siblings: () => T[],
  scrollStyle: { overflow: string },
) {
  const layers: T[] = [];
  const original = new Map<T, boolean>();
  let originalOverflow = '';
  const sync = () => {
    const top = layers.at(-1);
    if (!top) {
      for (const [node, inert] of original) node.inert = inert;
      original.clear();
      scrollStyle.overflow = originalOverflow;
      return;
    }
    for (const node of new Set([...siblings(), ...layers])) {
      if (!original.has(node)) original.set(node, node.inert);
      node.inert = node !== top;
    }
    scrollStyle.overflow = 'hidden';
  };
  return (node: T) => {
    if (!layers.length) originalOverflow = scrollStyle.overflow;
    layers.push(node);
    sync();
    return () => {
      const index = layers.indexOf(node);
      if (index < 0) return;
      layers.splice(index, 1);
      sync();
    };
  };
}
