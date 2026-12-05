/**
 * The pointer state behind a chart or table whose ratios can be taken against
 * a figure other than the best: a mouse over a figure takes them against it
 * while it is there, and a click or a tap pins one, which the ratios are taken
 * against once the mouse leaves, until another is pinned.
 *
 * Only a mouse hovers. A tap fires `pointerover`, then a touch's
 * `pointerleave` as the finger lifts, then `click`: hover followed for every
 * pointer, a tap shows the figure tapped, the one pinned before, and the one
 * tapped again, which on iOS reads as the ratios flashing other values before
 * they settle. Followed for a mouse alone, a tap is the one change its click
 * makes.
 *
 * @module
 */

/**
 * One chart's or table's anchor: the figure hovered by a mouse, else the one
 * pinned by a click or a tap, else none, for the best.
 */
export class BenchmarkPointer<T> {
	/** The figure a mouse is over, if any. */
	hovered: T | null = $state(null);
	/** The figure last clicked or tapped, if any. */
	pinned: T | null = $state(null);

	/** The figure the ratios are taken against: the hovered, else the pinned. */
	get anchor(): T | null {
		return this.hovered ?? this.pinned;
	}

	/**
	 * A pointer over a figure, or over none: followed for a mouse alone.
	 *
	 * @param key - the figure under the pointer, or null for none
	 */
	over(event: PointerEvent, key: T | null): void {
		if (event.pointerType === 'mouse') this.hovered = key;
	}

	/** A pointer leaving the chart or table: followed for a mouse alone. */
	leave(event: PointerEvent): void {
		if (event.pointerType === 'mouse') this.hovered = null;
	}

	/**
	 * A click or a tap on a figure, or on none, which keeps the pin.
	 *
	 * @param key - the figure clicked, or null for none
	 */
	click(key: T | null): void {
		if (key !== null) this.pinned = key;
	}
}
