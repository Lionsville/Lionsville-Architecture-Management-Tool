// SPDX-License-Identifier: AGPL-3.0-only
// SPDX-FileCopyrightText: 2024–2026 Lionsville Group BV

/** A binary min-heap of numbers by cost, on flat arrays: the search pushes a few hundred thousand of them. */
export class Heap {
  private costs = new Float64Array(1024);
  private items = new Int32Array(1024);
  size = 0;

  clear(): void {
    this.size = 0;
  }

  push(cost: number, item: number): void {
    if (this.size === this.costs.length) this.grow();
    const { costs, items } = this;
    let at = this.size++;
    while (at > 0) {
      const parent = (at - 1) >> 1;
      if (costs[parent]! <= cost) break;
      costs[at] = costs[parent]!;
      items[at] = items[parent]!;
      at = parent;
    }
    costs[at] = cost;
    items[at] = item;
  }

  /** The cost on top, or Infinity when there is nothing. */
  top(): number {
    return this.size === 0 ? Infinity : this.costs[0]!;
  }

  pop(): number {
    const { costs, items } = this;
    const answer = items[0]!;
    const size = --this.size;
    const cost = costs[size]!;
    const item = items[size]!;
    let at = 0;
    for (;;) {
      let child = 2 * at + 1;
      if (child >= size) break;
      if (child + 1 < size && costs[child + 1]! < costs[child]!) child++;
      if (costs[child]! >= cost) break;
      costs[at] = costs[child]!;
      items[at] = items[child]!;
      at = child;
    }
    costs[at] = cost;
    items[at] = item;
    return answer;
  }

  private grow(): void {
    const costs = new Float64Array(this.costs.length * 2);
    const items = new Int32Array(costs.length);
    costs.set(this.costs);
    items.set(this.items);
    this.costs = costs;
    this.items = items;
  }
}
