import { assert, describe, test } from 'vitest';

import { BenchmarkPointer } from '#routes/docs/benchmarks/benchmark_pointer.svelte.ts';

// the events as the pointer handlers read them: only their kind of pointer
const mouse = { pointerType: 'mouse' } as PointerEvent;
const touch = { pointerType: 'touch' } as PointerEvent;
const pen = { pointerType: 'pen' } as PointerEvent;

describe('BenchmarkPointer', () => {
	test('a mouse over a figure anchors it while there, and leaving falls back to none', () => {
		const pointer: BenchmarkPointer<string> = new BenchmarkPointer();
		assert.strictEqual(pointer.anchor, null);
		pointer.over(mouse, 'zod');
		assert.strictEqual(pointer.anchor, 'zod');
		pointer.leave(mouse);
		assert.strictEqual(pointer.anchor, null);
	});

	test('a click pins a figure, which a mouse over another passes over and leaving returns to', () => {
		const pointer: BenchmarkPointer<string> = new BenchmarkPointer();
		pointer.over(mouse, 'zod');
		pointer.click('zod');
		pointer.over(mouse, 'valibot');
		assert.strictEqual(pointer.anchor, 'valibot');
		pointer.leave(mouse);
		assert.strictEqual(pointer.anchor, 'zod');
		// a click on no figure keeps the pin
		pointer.click(null);
		assert.strictEqual(pointer.anchor, 'zod');
	});

	test('a tap changes the anchor once, to the figure tapped, with no other in between', () => {
		const pointer: BenchmarkPointer<string> = new BenchmarkPointer();
		pointer.click('zod');
		// a tap on another figure: over, a touch's leave as the finger lifts, then the click
		const seen: Array<string | null> = [];
		pointer.over(touch, 'valibot');
		seen.push(pointer.anchor);
		pointer.leave(touch);
		seen.push(pointer.anchor);
		pointer.click('valibot');
		seen.push(pointer.anchor);
		assert.deepStrictEqual(seen, ['zod', 'zod', 'valibot']);
		// and a pen, which hovers on some screens and taps on all, is taken as a tap
		pointer.over(pen, 'typebox');
		pointer.leave(pen);
		assert.strictEqual(pointer.anchor, 'valibot');
	});

	test('a key that is an object is held as it is given', () => {
		const pointer: BenchmarkPointer<{ row: string; column: string }> = new BenchmarkPointer();
		const cell = { row: 'time:valid:list', column: 'zod' };
		pointer.click(cell);
		assert.strictEqual(pointer.anchor, cell);
	});
});
