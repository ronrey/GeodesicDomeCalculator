// Cutting struts from stock lengths: first-fit decreasing, which is within 11/9 of optimal
// and in practice usually optimal for the handful of lengths a dome uses.

/**
 * @param {{label:string, length:number, count:number}[]} pieces
 * @param {number} stockLength
 * @param {number} kerf  material lost to each saw cut
 * @returns {{sticks:number, patterns:{count:number, pieces:string[], used:number, offcut:number}[],
 *            tooLong:string[], efficiency:number}}
 */
export function packStock(pieces, stockLength, kerf = 0) {
  const tooLong = pieces.filter((p) => p.length > stockLength + 1e-12).map((p) => p.label);
  const queue = pieces
    .filter((p) => p.length <= stockLength + 1e-12 && p.length > 0)
    .flatMap((p) => Array.from({ length: p.count }, () => p))
    .sort((a, b) => b.length - a.length);

  const sticks = [];
  for (const piece of queue) {
    // Each piece after the first on a stick costs one kerf.
    const fits = (stick) => stick.used + (stick.pieces.length ? kerf : 0) + piece.length <= stockLength + 1e-12;
    let stick = sticks.find(fits);
    if (!stick) {
      stick = { pieces: [], used: 0 };
      sticks.push(stick);
    }
    stick.used += (stick.pieces.length ? kerf : 0) + piece.length;
    stick.pieces.push(piece.label);
  }

  const patterns = new Map();
  for (const stick of sticks) {
    const key = stick.pieces.join("+");
    if (!patterns.has(key))
      patterns.set(key, { count: 0, pieces: stick.pieces, used: stick.used, offcut: stockLength - stick.used });
    patterns.get(key).count += 1;
  }
  const usedLength = queue.reduce((s, p) => s + p.length, 0);
  return {
    sticks: sticks.length,
    patterns: [...patterns.values()].sort((a, b) => b.count - a.count),
    tooLong,
    efficiency: sticks.length ? usedLength / (sticks.length * stockLength) : 0,
  };
}
