import { describe, expect, it } from 'vitest';
import { Queue } from './queue';

describe('Queue', () => {
  it('starts empty', () => {
    const queue = new Queue<number>();
    expect(queue.size).toBe(0);
    expect(queue.isEmpty()).toBe(true);
    expect(queue.dequeue()).toBeUndefined();
    expect(queue.peek()).toBeUndefined();
  });

  it('returns items in first-in-first-out order', () => {
    const queue = new Queue<string>();
    queue.enqueue('a');
    queue.enqueue('b');
    queue.enqueue('c');
    expect(queue.size).toBe(3);
    expect(queue.peek()).toBe('a');
    expect(queue.dequeue()).toBe('a');
    expect(queue.dequeue()).toBe('b');
    expect(queue.size).toBe(1);
    expect(queue.dequeue()).toBe('c');
    expect(queue.isEmpty()).toBe(true);
    expect(queue.dequeue()).toBeUndefined();
  });

  it('can be reused after being drained', () => {
    const queue = new Queue<number>();
    queue.enqueue(1);
    expect(queue.dequeue()).toBe(1);
    expect(queue.dequeue()).toBeUndefined();
    queue.enqueue(2);
    expect(queue.size).toBe(1);
    expect(queue.dequeue()).toBe(2);
  });

  it('keeps order and size correct across internal compactions', () => {
    const queue = new Queue<number>();
    const dequeued: number[] = [];
    let nextValue = 0;
    // Interleave so the head index repeatedly crosses the compaction threshold.
    for (let round = 0; round < 200; round++) {
      for (let i = 0; i < 7; i++) queue.enqueue(nextValue++);
      for (let i = 0; i < 5; i++) dequeued.push(queue.dequeue()!);
      expect(queue.size).toBe(nextValue - dequeued.length);
      expect(queue.peek()).toBe(dequeued.length);
    }
    while (!queue.isEmpty()) dequeued.push(queue.dequeue()!);
    expect(dequeued).toEqual(Array.from({ length: nextValue }, (_, i) => i));
  });

  it('handles a large number of items', () => {
    const queue = new Queue<number>();
    for (let i = 0; i < 100_000; i++) queue.enqueue(i);
    let sum = 0;
    let previous = -1;
    while (!queue.isEmpty()) {
      const value = queue.dequeue()!;
      expect(value).toBe(previous + 1);
      previous = value;
      sum += value;
    }
    expect(sum).toBe((99_999 * 100_000) / 2);
  });

  it('can store undefined-like falsy values without confusing emptiness', () => {
    const queue = new Queue<number | null>();
    queue.enqueue(0);
    queue.enqueue(null);
    expect(queue.size).toBe(2);
    expect(queue.dequeue()).toBe(0);
    expect(queue.dequeue()).toBeNull();
    expect(queue.isEmpty()).toBe(true);
  });
});
