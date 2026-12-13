/**
 * FIFO queue with O(1) amortised enqueue and dequeue.
 *
 * `Array.prototype.shift()` moves every remaining element one slot to the
 * left, which costs O(n) per call and would turn BFS into O(V^2). This queue
 * instead keeps a `head` index into a backing array and simply advances it on
 * dequeue. Once at least half of the array is dead space in front of `head`,
 * the consumed prefix is dropped in one step; each element is moved at most
 * once by such a compaction on average, so the amortised cost stays O(1) and
 * memory stays proportional to the number of queued items.
 */
export class Queue<T> {
  private items: T[] = [];
  private head = 0;

  /** Number of queued items. O(1). */
  get size(): number {
    return this.items.length - this.head;
  }

  /** O(1). */
  isEmpty(): boolean {
    return this.size === 0;
  }

  /** Adds an item at the back. O(1) amortised. */
  enqueue(item: T): void {
    this.items.push(item);
  }

  /** Removes and returns the front item, or `undefined` when empty. O(1) amortised. */
  dequeue(): T | undefined {
    if (this.head >= this.items.length) {
      return undefined;
    }
    const item = this.items[this.head];
    this.head += 1;
    if (this.head >= 32 && this.head * 2 >= this.items.length) {
      this.items = this.items.slice(this.head);
      this.head = 0;
    }
    return item;
  }

  /** Returns the front item without removing it, or `undefined` when empty. O(1). */
  peek(): T | undefined {
    return this.items[this.head];
  }
}
