<script lang="ts">
	import {
		column_is_compiled,
		format_matrix_ratio,
		to_matrix_bars,
		to_matrix_level_pairs,
		to_matrix_ratio_color,
		to_matrix_unnumbered,
		to_off_scale,
		to_ranked_columns,
		type MatrixColumn,
		type MatrixRow
	} from './benchmark_matrix.ts';
	import { BenchmarkPointer } from './benchmark_pointer.svelte.ts';
	import BenchmarksNotes from './BenchmarksNotes.svelte';

	const {
		columns,
		row,
		title,
		note = null,
		about = [],
		notes = true,
		href = null
	}: {
		/**
		 * The libraries shown: the bars are ranked best first, and the notes keep this order.
		 * The row of one that is compiled is striped, where the roster says how each runs a
		 * schema: the page that draws the chart says what a stripe is.
		 */
		columns: ReadonlyArray<MatrixColumn>;
		/** The figures drawn, a bar for each library shown, with ratios against the row's baseline. */
		row: MatrixRow;
		/** What the chart measures, as a heading. */
		title: string;
		/** Under the bars, after which direction is better: the unit and what was measured. */
		note?: string | null;
		/**
		 * The kinds of figure the chart measures: what the roster says of a library's
		 * figure of any of them is printed under the bars.
		 */
		about?: ReadonlyArray<string>;
		/**
		 * Whether the roster's notes about `about` are printed under the bars: not where a
		 * table under the chart prints the same, so a note is said once.
		 */
		notes?: boolean;
		/** Where every row behind the figure is, which the heading then links to. */
		href?: string | null;
	} = $props();

	// the column the ratios are taken against: the bar a mouse is over, else the one
	// clicked or tapped, else the best in the row, as in the tables
	const pointer: BenchmarkPointer<string> = new BenchmarkPointer();

	// the column of the bar an event is on, where the bar has a ratio
	const to_column = (event: Event): string | null =>
		(event.target as Element).closest<HTMLElement>('[data-column]')?.dataset.column ?? null;

	// what a library's name says on hover of how it runs a schema
	const TIER_TITLES = {
		interpreted: 'interpreted: the schema is walked for every input',
		compiled: 'compiled: the schema is compiled to code as the program starts',
		aot: 'AOT: the schema is compiled ahead of time, as the program is built'
	} as const;

	const columns_by_id = $derived(new Map(columns.map((column) => [column.id, column])));
	// best first, which hovering leaves as it is: the numbers don't change, only the ratios
	const ranked = $derived(
		to_ranked_columns(
			row,
			columns.map((column) => column.id)
		)
	);
	// the columns the bars are scaled without, each drawn cut where it is past the rest
	const off_scale = $derived(to_off_scale(columns, about));
	const bars = $derived(to_matrix_bars(row, ranked, pointer.anchor, off_scale));
	const cut = $derived(bars.filter((bar) => bar.cut));
	const level = $derived(bars.some((bar) => bar.ratio?.level === 'spread'));
	// the bars with no number, by what each says in place of one and why: the reason is
	// said under the bars, and not only on hover
	const unnumbered = $derived(to_matrix_unnumbered(bars));
	// the pairs level with each other and not with the baseline, which no ratio marks
	const level_pairs = $derived(
		to_matrix_level_pairs(row, ranked, bars.find((bar) => bar.ratio?.baseline)?.column ?? null)
	);
</script>

<figure class="bar-chart">
	<figcaption>
		<strong>
			{#if href}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
				<a {href}>{title}</a>
			{:else}
				{title}
			{/if}
		</strong>
	</figcaption>
	{#if row.empty !== null}
		<p><small>{row.empty}</small></p>
	{:else}
		<!-- a table to assistive tech: each row is one library, its cells the name, the
			number, and the ratio; the bar only repeats the number, so it is hidden. A mouse
			over a bar re-baselines the ratios on it and a click or a tap pins it, a pointer
			affordance over numbers that are all shown regardless, so it has no keyboard path -->
		<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
		<div
			class="bars"
			role="table"
			aria-label={title}
			onpointerover={(event) => {
				// one delegated listener: the bar under the pointer names its column, and one
				// without a ratio names none, so the baseline stays where it was
				const column = to_column(event);
				if (column !== null) pointer.over(event, column);
			}}
			onpointerleave={(event) => pointer.leave(event)}
			onclick={(event) => pointer.click(to_column(event))}
		>
			{#each bars as bar (bar.column)}
				{@const column = columns_by_id.get(bar.column)!}
				<div
					class={['bar-row', { 'benchmarks-anchor': bar.ratio?.baseline, missing: !bar.has_value }]}
					role="row"
					data-column={bar.ratio === undefined ? undefined : bar.column}
				>
					<span class="bar-label" role="rowheader" title={column.tier && TIER_TITLES[column.tier]}>
						{column.label}
					</span>
					<div class={['bar-track', { compiled: column_is_compiled(column) }]} aria-hidden="true">
						{#if bar.fraction > 0}
							<div
								class={['bar-fill', { cut: bar.cut, compiled: column_is_compiled(column) }]}
								style:width="{bar.fraction * 100}%"
								style:background-color={column.color}
							></div>
						{/if}
					</div>
					<span class="bar-value" role="cell" title={bar.why}>{bar.text}</span>
					<span
						class="bar-ratio"
						role="cell"
						style:color={bar.ratio && to_matrix_ratio_color(bar.ratio)}
					>
						{#if bar.ratio !== undefined}
							{format_matrix_ratio(bar.ratio)}
						{/if}
					</span>
				</div>
			{/each}
		</div>
	{/if}
	<p class="bar-notes">
		<small>
			{`${row.direction} is better${note ? ` — ${note}` : ''}`}{#if level}
				. A ratio marked <code>≈</code> is of two figures whose readings overlap: not a difference,
				and not ranked
			{/if}{#if level_pairs.length}
				. Level with each other, their readings overlapping, in whatever order they are drawn:
				{level_pairs
					.map((pair) => pair.map((id) => columns_by_id.get(id)!.label).join(' and '))
					.join('; ')}
			{/if}{#each unnumbered as { text, why, columns: ids } (text + why)}
				. {text[0]!.toUpperCase() + text.slice(1)}:
				{ids.map((id) => columns_by_id.get(id)!.label).join(' and ')}, as {why}
			{/each}{#if cut.length}
				. Cut short, since a bar at the others' scale would run off the chart:
				{cut.map((bar) => columns_by_id.get(bar.column)!.label).join(', ')}
			{/if}
		</small>
	</p>
	{#if notes}
		<BenchmarksNotes {columns} {about} />
	{/if}
</figure>

<style>
	.bar-chart {
		margin: 0 0 var(--space_xl4) 0;
	}
	figcaption {
		margin-bottom: var(--space_xs);
	}
	.bar-notes {
		margin: var(--space_xs) 0 0 0;
		line-height: var(--line_height_sm);
	}
	/* the chart is the grid and its rows are subgrids, so the columns size to their
	 * content; the ratio column is held at a fixed width so re-baselining shifts nothing */
	.bars {
		container: bar-chart / inline-size;
		display: grid;
		grid-template-columns:
			[label] max-content [track] minmax(0, 1fr) [value] max-content
			[ratio] 7ch;
		column-gap: var(--space_md);
	}
	.bar-row {
		display: grid;
		grid-template-columns: subgrid;
		grid-column: 1 / -1;
		align-items: center;
		padding: var(--space_xs) var(--space_xs) var(--space_xs) var(--space_md);
	}
	.bar-row.missing {
		opacity: 0.6;
	}
	/* a bar the ratios can be taken against: a mouse over it does, and a click keeps it.
	 * `manipulation` lets a tap through without waiting to see if it is a double tap */
	.bar-row[data-column] {
		cursor: pointer;
		touch-action: manipulation;
	}
	.bar-row:global(.benchmarks-anchor) {
		background-color: var(--ink_05);
	}
	.bar-label,
	.bar-value,
	.bar-ratio {
		white-space: nowrap;
	}
	.bar-label {
		grid-column: label;
	}
	.bar-track {
		grid-column: track;
		height: 1.2rem;
		border-radius: var(--border_radius_xs);
		background: var(--ink_05);
	}
	.bar-fill {
		height: 100%;
		min-width: 2px;
		border-radius: var(--border_radius_xs);
	}
	/* a row of compiled code is striped along its whole track, so a bar too short to
	 * show a stripe, as the fastest are, still reads as one */
	.bar-track.compiled {
		background-image: repeating-linear-gradient(
			135deg,
			transparent 0 0.3rem,
			var(--ink_10) 0.3rem 0.5rem
		);
	}
	/* and its bar is striped with the page's own color, over the library's */
	.bar-fill.compiled {
		background-image: repeating-linear-gradient(
			135deg,
			transparent 0 0.3rem,
			color-mix(in oklch, var(--shade_00) 60%, transparent) 0.3rem 0.5rem
		);
	}
	/* a bar past the scale of the rest: full, and torn at its end */
	.bar-fill.cut {
		border-radius: var(--border_radius_xs) 0 0 var(--border_radius_xs);
		mask-image: linear-gradient(
			to right,
			#000 calc(100% - 1.2rem),
			transparent calc(100% - 1.2rem),
			transparent calc(100% - 0.9rem),
			#000 calc(100% - 0.9rem),
			#000 calc(100% - 0.6rem),
			transparent calc(100% - 0.6rem),
			transparent calc(100% - 0.3rem),
			#000 calc(100% - 0.3rem)
		);
	}
	.bar-value {
		grid-column: value;
		text-align: right;
		font-variant-numeric: tabular-nums;
	}
	.bar-ratio {
		grid-column: ratio;
		text-align: right;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}
	/* too narrow for a bar beside its label: the label takes a line of its own */
	@container bar-chart (max-width: 32rem) {
		.bar-label {
			grid-column: 1 / -1;
		}
	}
</style>
