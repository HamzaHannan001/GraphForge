/**
 * Priority queue backed by a binary heap stored in an array.
 *
 * The element that `compare` orders first is always at index 0. For the
 * element at index i, its parent is at floor((i - 1) / 2) and its children at
 * 2i + 1 and 2i + 2, so the tree needs no pointers.
 *
 * push: O(log n)   - append, then sift up along one root path
 * pop:  O(log n)   - move the last element to the root, then sift down
 * peek: O(1)
 * Space: O(n)
 *
 * `compare(a, b)` must return a negative number when `a` should leave the
 * queue before `b`, a positive number for the opposite, and 0 for a tie. For a
 * deterministic result the comparison should never tie (include a tie-breaker
 * such as an insertion counter), because a heap is not a stable structure.
 */
export class PriorityQueue<T> {
  private readonly heap: T[] = [];
  private readonly compare: (a: T, b: T) => number;

  constructor(compare: (a: T, b: T) => number) {
    this.compare = compare;
  }

  get size(): number {
    return this.heap.length;
  }

  isEmpty(): boolean {
    return this.heap.length === 0;
  }

  /** The next element to leave the queue, without removing it. */
  peek(): T | undefined {
    return this.heap[0];
  }

  push(item: T): void {
    const heap = this.heap;
    heap.push(item);
    // Sift up: swap with the parent while the new item should come first.
    let index = heap.length - 1;
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if (this.compare(heap[index]!, heap[parent]!) >= 0) break;
      [heap[index], heap[parent]] = [heap[parent]!, heap[index]!];
      index = parent;
    }
  }

  /** Removes and returns the first element, or `undefined` if the queue is empty. */
  pop(): T | undefined {
    const heap = this.heap;
    const first = heap[0];
    const last = heap.pop();
    if (heap.length === 0 || last === undefined) {
      return first;
    }
    heap[0] = last;
    // Sift down: swap with the smaller child while a child should come first.
    let index = 0;
    for (;;) {
      const left = 2 * index + 1;
      const right = left + 1;
      let smallest = index;
      if (left < heap.length && this.compare(heap[left]!, heap[smallest]!) < 0) smallest = left;
      if (right < heap.length && this.compare(heap[right]!, heap[smallest]!) < 0) smallest = right;
      if (smallest === index) break;
      [heap[index], heap[smallest]] = [heap[smallest]!, heap[index]!];
      index = smallest;
    }
    return first;
  }
}
