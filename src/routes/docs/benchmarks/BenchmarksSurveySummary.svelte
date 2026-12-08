<script lang="ts">
	import { format_ratio } from './benchmark_format.ts';
	import {
		format_matrix_ratio,
		to_matrix_ratio_color,
		type MatrixColumn
	} from './benchmark_matrix.ts';
	import { SURVEY_ALL, type SurveySummaryRow } from './benchmark_sections.ts';
	import BenchmarksLabel from './BenchmarksLabel.svelte';

	const {
		rows,
		subject,
		others
	}: {
		/** A row for each kind of work the survey's rows do, and one for all of them. */
		rows: ReadonlyArray<SurveySummaryRow>;
		/** The library every row is of. */
		subject: MatrixColumn;
		/** The columns it is compared with, in column order: the other libraries, and itself in another mode. */
		others: ReadonlyArray<MatrixColumn>;
	} = $props();
</script>

<div class="benchmarks-table-scroll">
	<table>
		<caption>
			The time of <BenchmarksLabel column={subject} /> over that of each other column, as a
			geometric mean over the rows of one kind of work: under <code>1.00×</code> it is the faster of
			the two, and over it the other is. A mean marked <code>≈</code> has <code>1.00×</code> inside
			what its rows' spreads let it range over, printed under it, and names neither. Each mean also
			says how many of its rows the other is ahead on, by more than the two spreads together.
		</caption>
		<thead>
			<tr>
				<th scope="col">what a parse does</th>
				<th scope="col" class="benchmarks-num">rows</th>
				{#each others as other (other.id)}
					<th scope="col" class="benchmarks-num">over <BenchmarksLabel column={other} /></th>
				{/each}
			</tr>
		</thead>
		<tbody>
			{#each rows as row (row.does)}
				<tr class={{ summary: row.does === SURVEY_ALL }}>
					<th scope="row">{row.does === SURVEY_ALL ? 'every row' : row.does}</th>
					<td class="benchmarks-num">{row.rows}</td>
					{#each others as other (other.id)}
						{@const cell = row.others[other.id]}
						{#if !cell}
							<td class="benchmarks-num text_70"><small>no figure</small></td>
						{:else}
							<!-- a mean that names neither is tinted as level, whatever it reads -->
							{@const tinted = cell.ratio !== null}
							<td
								class={['benchmarks-num', { tinted }]}
								style:--ratio_color={cell.ratio === null
									? undefined
									: to_matrix_ratio_color({
											ratio: cell.ratio,
											level: cell.level ? 'spread' : null
										})}
							>
								{cell.ratio === null
									? 'at the call floor'
									: format_matrix_ratio({ ratio: cell.ratio, level: cell.level ? 'spread' : null })}
								{#if cell.band !== null && cell.band.low !== cell.band.high}
									<small class="text_70">
										{format_ratio(cell.band.low)} to {format_ratio(cell.band.high)}
									</small>
								{/if}
								<small>ahead on {cell.ahead} of {cell.compared}</small>
							</td>
						{/if}
					{/each}
				</tr>
			{/each}
		</tbody>
	</table>
</div>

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
	td small {
		display: block;
	}
	.summary :is(th, td) {
		font-weight: 700;
	}
	.tinted {
		background-color: color-mix(in hsl, var(--ratio_color) 24%, transparent);
	}
</style>
