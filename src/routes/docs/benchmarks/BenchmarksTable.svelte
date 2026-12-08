<script lang="ts">
	import type { Snippet } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';

	import { format_percent } from './benchmark_format.ts';
	import {
		format_matrix_entry,
		format_matrix_ratio,
		format_matrix_value,
		matrix_row_baseline,
		matrix_row_entry,
		matrix_row_scale,
		matrix_row_value,
		to_matrix_ratio_color,
		to_matrix_ratios,
		to_off_scale,
		type MatrixColumn,
		type MatrixEntry,
		type MatrixGroup,
		type MatrixRatio,
		type MatrixRow
	} from './benchmark_matrix.ts';
	import { BenchmarkPointer } from './benchmark_pointer.svelte.ts';
	import BenchmarksLabel from './BenchmarksLabel.svelte';
	import BenchmarksNotes from './BenchmarksNotes.svelte';

	const {
		columns,
		groups,
		heading,
		label,
		bars = false,
		fold = false,
		about = [],
		children
	}: {
		/** The libraries shown, in column order. */
		columns: ReadonlyArray<MatrixColumn>;
		/** The rows, a group to each heading, with its summary row if it has one. */
		groups: ReadonlyArray<MatrixGroup>;
		/** The heading of the first column: what a row is. */
		heading: string;
		/** The accessible name of the table's scrolling region. */
		label: string;
		/**
		 * Whether each number draws a bar beneath it, on one scale across its row,
		 * so a row's libraries compare by eye as well as by ratio.
		 */
		bars?: boolean;
		/**
		 * Whether a group with a summary row shows only that until it is opened, or
		 * a group without one only its heading. A lone group is shown open.
		 */
		fold?: boolean;
		/**
		 * The kinds of figure the table measures: what the roster says of a library's
		 * figure of any of them is printed under the table.
		 */
		about?: ReadonlyArray<string>;
		/** The caption: what the table shows. */
		children?: Snippet;
	} = $props();

	const column_ids = $derived(columns.map((column) => column.id));
	// the columns a row's bars are scaled without, whose own bars stop at the cell's width
	const off_scale = $derived(to_off_scale(columns, about));

	// the cell a mouse is over, else the one clicked or tapped: its row's ratios are
	// taken against its column, and every other row keeps its own best
	const pointer: BenchmarkPointer<{ row: string; column: string }> = new BenchmarkPointer();

	// the cell an event is on, where it has a number
	const to_cell = (event: Event): { row: string; column: string } | null => {
		const cell = (event.target as Element).closest<HTMLElement>('[data-column]');
		const row = cell?.closest<HTMLElement>('[data-row]');
		return cell && row ? { row: row.dataset.row!, column: cell.dataset.column! } : null;
	};

	// the folding groups that are open
	const opened: SvelteSet<string> = new SvelteSet();

	const count_cells = (group: MatrixGroup): number =>
		group.rows.filter((row) => row.kind === 'cell').length;

	const folds = (group: MatrixGroup): boolean =>
		fold && groups.length > 1 && count_cells(group) > 0;

	const toggle_group = (key: string): void => {
		if (!opened.delete(key)) opened.add(key);
	};

	// the hovered cell anchors its row, else the pinned one, and either only when its
	// number can be ranked, so the pointer on a cell with none leaves the row as it was
	const to_anchor = (row: MatrixRow): string | null => {
		for (const cell of [pointer.hovered, pointer.pinned]) {
			if (cell?.row === row.key && matrix_row_baseline(row, column_ids, cell.column) !== null) {
				return cell.column;
			}
		}
		return null;
	};

	const to_title = (entry: MatrixEntry): string | undefined => {
		const lines =
			entry.kind === 'value'
				? [...(entry.unranked ? [entry.unranked] : []), ...entry.details]
				: entry.why === null
					? []
					: [entry.why];
		return lines.join('\n') || undefined;
	};

	const to_ratio_title = (ratio: MatrixRatio): string | undefined =>
		ratio.level === 'spread'
			? 'inside what the two numbers range over: not a difference'
			: ratio.level === 'floor'
				? 'a time here is at the call floor, so the ratio is mostly of two calls: not a difference'
				: undefined;
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div class="benchmarks-table-scroll" tabindex="0" role="region" aria-label={label}>
	<table>
		{#if children}
			<caption>{@render children()}</caption>
		{/if}
		<thead>
			<tr>
				<th scope="col">{heading}</th>
				{#each columns as column (column.id)}
					<th scope="col" class="benchmarks-num" title={column.note}>
						<BenchmarksLabel {column} />
					</th>
				{/each}
			</tr>
		</thead>
		{#each groups as group (group.key)}
			{@const group_folds = folds(group)}
			{@const group_open = !group_folds || opened.has(group.key)}
			<!-- a mouse over a cell re-baselines its row on it, and leaving the group restores
				every row's own best, or the cell clicked or tapped, which stays: a pointer
				affordance over numbers that are all shown regardless, so it has no keyboard path -->
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
			<tbody
				onpointerover={(event) => pointer.over(event, to_cell(event))}
				onpointerleave={(event) => pointer.leave(event)}
				onclick={(event) => pointer.click(to_cell(event))}
			>
				{#if groups.length > 1 || group.note}
					<tr class="group">
						<th scope="rowgroup" colspan={columns.length + 1}>
							{group.label}
							{#if group.note}<small>{group.note}</small>{/if}
							{#if group_folds}
								<button
									type="button"
									class="plain"
									aria-expanded={group_open}
									aria-label="{group_open ? 'hide' : 'show'} the rows of {group.label}"
									onclick={() => toggle_group(group.key)}
								>
									{group_open
										? 'hide'
										: `show ${count_cells(group)} ${count_cells(group) === 1 ? 'row' : 'rows'}`}
								</button>
							{/if}
						</th>
					</tr>
				{/if}
				{#each group.rows as row (row.key)}
					{#if group_open || row.kind === 'summary'}
						{@const anchor = to_anchor(row)}
						{@const ratios = to_matrix_ratios(row, column_ids, anchor)}
						{@const max = bars ? matrix_row_scale(row, column_ids, off_scale) : 0}
						<tr class={{ summary: row.kind === 'summary' }} data-row={row.key}>
							<th scope="row">
								{row.label}
								{#if row.note}<small>{row.note}</small>{/if}
							</th>
							{#if row.empty !== null}
								<td colspan={columns.length}>{row.empty}</td>
							{:else}
								{#each columns as column (column.id)}
									{@const entry = matrix_row_entry(row, column.id)}
									{@const ratio = ratios[column.id]}
									<!-- a ratio that is no difference is tinted as level, whatever it reads -->
									{@const tinted = ratio !== undefined}
									<td
										class={[
											'benchmarks-num',
											{
												tinted,
												anchors: ratio !== undefined,
												'benchmarks-anchor': ratio?.baseline,
												text_70: entry.kind === 'none'
											}
										]}
										style:--ratio_color={tinted ? to_matrix_ratio_color(ratio) : undefined}
										data-column={entry.kind === 'value' ? column.id : undefined}
										title={to_title(entry)}
									>
										{#if entry.kind === 'value'}
											{format_matrix_entry(entry, row.unit)}
											{#if entry.band !== null &&
												row.kind === 'summary' &&
												!(entry.spread !== null && entry.text === null)
											}
												<small class="text_70">
													{format_matrix_value(entry.band.low, row.unit)} to
													{format_matrix_value(entry.band.high, row.unit)}
												</small>
											{/if}
											<!-- the ratio and the spread share a line, so a row is two lines -->
											{#if ratio !== undefined || (entry.spread !== null && entry.text === null)}
												<small>
													{#if entry.spread !== null && entry.text === null}
														<span class="text_70">±{format_percent(entry.spread)}</span>
													{/if}
													{#if ratio !== undefined}
														<span class="ratio" title={to_ratio_title(ratio)}>
															{format_matrix_ratio(ratio)}
														</span>
													{/if}
												</small>
											{/if}
											{#if bars && max > 0}
												<!-- repeats the number for the eye, so it is hidden from assistive tech -->
												<span class="bar" aria-hidden="true">
													{#if (matrix_row_value(row, column.id) ?? 0) > 0}
														<!-- past the scale of the row's other bars, it is full and torn at its end -->
														<span
															class={['bar-fill', { cut: matrix_row_value(row, column.id)! > max }]}
															style:width="{Math.min(matrix_row_value(row, column.id)! / max, 1) *
																100}%"
															style:background={column.color}
														></span>
													{/if}
												</span>
											{/if}
										{:else}
											<small>{entry.text}</small>
										{/if}
									</td>
								{/each}
							{/if}
						</tr>
					{/if}
				{/each}
			</tbody>
		{/each}
	</table>
</div>
{#if bars && off_scale.length}
	<p>
		<small>
			A row's bars are drawn to the scale of the other libraries where
			{off_scale.map((id) => columns.find((column) => column.id === id)!.label).join(', ')} is past
			them: its bar is then cut short, and its number is whole.
		</small>
	</p>
{/if}
<BenchmarksNotes {columns} {about} />

<style>
	table {
		width: 100%;
	}
	caption {
		text-align: left;
		margin-bottom: var(--space_xs);
	}
	tbody th {
		font-weight: inherit;
		text-align: left;
	}
	/* dense: small print in tight cells, a row two lines */
	table {
		font-size: var(--font_size_sm);
		line-height: var(--line_height_sm);
	}
	th,
	td {
		padding: var(--space_xs2) var(--space_xs);
	}
	th small,
	td small {
		display: block;
	}
	/* a library's name wraps, so a column is as wide as its numbers */
	thead th {
		white-space: normal;
		vertical-align: bottom;
	}
	thead th :global(.chip) {
		display: block;
		margin-left: 0;
		width: fit-content;
	}
	thead th.benchmarks-num :global(.chip) {
		margin-left: auto;
	}
	/* what a row is stays in view while its numbers scroll sideways under it, opaque
	 * as the column headers are */
	tr > th:first-child {
		position: sticky;
		left: 0;
		z-index: 1;
		background-color: var(--shade_00);
	}
	thead th:first-child {
		z-index: 2;
	}
	/* over the opaque ground a sticky cell has, so it stays one */
	.group th {
		font-weight: 700;
		background-image: linear-gradient(var(--ink_05), var(--ink_05));
	}
	.group button {
		font-size: var(--font_size_sm);
		min-height: 0;
		padding: 0 var(--space_xs);
	}
	.summary :is(th, td) {
		font-weight: 700;
	}
	/* what a summary is of runs to a sentence, which a column as narrow as a scenario's
	 * name would stack into a row taller than its group */
	.summary th small {
		min-width: 12rem;
		font-weight: 400;
	}
	/* a cell its row's ratios can be taken against: a mouse over it does, and a click
	 * keeps it. `manipulation` lets a tap through without waiting to see if it is a
	 * double tap */
	.anchors {
		cursor: pointer;
		touch-action: manipulation;
	}
	.tinted {
		background-color: color-mix(in hsl, var(--ratio_color) 24%, transparent);
	}
	/* held at one width, as a chart's is, so taking a row's ratios against another
	 * cell, which rewrites every one of them, moves no column */
	.ratio {
		display: inline-block;
		min-width: 7ch;
		font-weight: 700;
	}
	/* one width in every column, so a bar's length compares across the libraries */
	.bar {
		display: block;
		width: 5rem;
		max-width: 100%;
		margin-left: auto;
		height: 0.25rem;
		margin-top: var(--space_xs4);
		border-radius: var(--border_radius_xs);
		background: var(--ink_05);
	}
	.bar-fill {
		display: block;
		height: 100%;
		min-width: 2px;
		border-radius: var(--border_radius_xs);
	}
	/* a bar past the scale of the rest, as a chart draws one */
	.bar-fill.cut {
		border-radius: var(--border_radius_xs) 0 0 var(--border_radius_xs);
		mask-image: linear-gradient(
			to right,
			#000 calc(100% - 0.8rem),
			transparent calc(100% - 0.8rem),
			transparent calc(100% - 0.6rem),
			#000 calc(100% - 0.6rem),
			#000 calc(100% - 0.4rem),
			transparent calc(100% - 0.4rem),
			transparent calc(100% - 0.2rem),
			#000 calc(100% - 0.2rem)
		);
	}
</style>
