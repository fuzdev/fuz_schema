<script lang="ts">
	// the classes the benchmarks components share, shipped with the routes that draw them
	import './docs/benchmarks/benchmarks.css';

	import { resolve } from '$app/paths';
	import { docs_slugify } from '@fuzdev/fuz_ui/docs_helpers.svelte.ts';
	import Svg from '@fuzdev/fuz_ui/Svg.svelte';
	import { logo_fuz_schema } from '@fuzdev/fuz_ui/logos.ts';

	import { format_list } from './docs/benchmarks/benchmark_format.ts';
	import { BENCHMARK_SECTION_TITLES } from './docs/benchmarks/benchmark_sections.ts';
	import { to_maintained_columns } from './docs/benchmarks/benchmark_matrix.ts';
	import BenchmarksChart from './docs/benchmarks/BenchmarksChart.svelte';
	import BenchmarksKinds from './docs/benchmarks/BenchmarksKinds.svelte';
	import BenchmarksText from './docs/benchmarks/BenchmarksText.svelte';
	import { to_shared_notes, without_shared_notes } from './docs/benchmarks/benchmark_headline.ts';
	import type { PageProps } from './$types.js';

	const { data }: PageProps = $props();

	// what the table calls each kind of library, as the list above the charts does
	const TIER_NAMES = { interpreted: 'interpreted', compiled: 'compiled', aot: 'AOT' } as const;

	const benchmarks = $derived(data.benchmarks);
	// the columns that are this library in another mode, which a file may have none of
	const modes = $derived(benchmarks ? to_maintained_columns(benchmarks.columns).modes : []);
	// what qualifies a library's figures in more than one chart, said once in the table
	// under the charts, and the columns each chart is drawn with, which hold the rest
	const shared = $derived(
		benchmarks ? to_shared_notes(benchmarks.charts, benchmarks.columns) : new Map()
	);
	const chart_columns = $derived(
		benchmarks ? without_shared_notes(benchmarks.columns, shared) : []
	);
	const tiered = $derived(benchmarks?.columns.some((column) => column.tier !== null) ?? false);
</script>

<main class="px_lg pb_xl9">
	<section class="width_atmost_md">
		<!-- the tagline sits to the right of the name, and wraps under it where they don't fit -->
		<header class="width_100 box justify-content:center gap_lg mt_xl2 mb_xl3">
			<h1 class="row gap_sm mb_0">
				fuz_schema
				<Svg data={logo_fuz_schema} size="1lh" aria-hidden="true" />
			</h1>
			<p class="text-align:center">a performance-focused schema library for JS</p>
		</header>
		<p>
			fuz_schema takes <a href="https://valibot.dev/">Valibot</a>'s approach, with a tree-shakeable
			function per schema and <code>pipe</code> for refinement, and pushes it further on bundle
			size, startup, memory, and speed, with simpler internals. It's published as
			<a href="https://www.npmjs.com/package/@fuzdev/fuz_schema"><code>@fuzdev/fuz_schema</code></a>
			and is pre-1.0; feedback is welcome in the
			<a href="https://github.com/fuzdev/fuz_schema/issues">issues</a> and
			<a href="https://github.com/fuzdev/fuz_schema/discussions">discussions</a>.
		</p>
		<p>
			For now this site has only benchmarks and the generated API reference. For usage docs, see the
			<a href="https://github.com/fuzdev/fuz_schema#readme">README</a>.
		</p>
		<div class="box mt_xl3">
			<div>
				<a href={resolve('/about')}>about</a> · <a href={resolve('/docs')}>docs</a> ·
				<a href={resolve('/docs/benchmarks')}>benchmarks</a> ·
				<a href="https://github.com/fuzdev/fuz_schema">source</a>
			</div>
		</div>
	</section>
	{#if benchmarks && benchmarks.charts.length}
		<section class="width_atmost_md">
			<h2 class="mt_0">Benchmark summary</h2>
			<p>
				The benchmark compares fuz_schema with
				{format_list(
					benchmarks.columns.filter((column) => !column.by_maintainer).map((column) => column.label)
				)}.
				{#if modes.length}
					{format_list(modes.map(({ column }) => column.label))}
					{modes.length === 1
						? `is ${modes[0]!.of.label} in another mode, and not another library.`
						: `are ${modes[0]!.of.label} in its other modes, and not other libraries.`}
				{/if}
				Each heading links to the rows behind its figure, and
				<a href={resolve('/docs/benchmarks')}>the benchmarks page</a> says how each was measured.
			</p>
			<p>
				The charts set every library side by side. How a library runs a schema decides which figures
				are like for like:
			</p>
			<BenchmarksKinds columns={benchmarks.columns} />
			<p>
				{#if tiered}
					The charts stripe the row of a compiled library, AOT or not.
				{/if}
				The <a href="https://github.com/fuzdev/fuz_schema#fuz_schema">README's claims</a> compare
				like with like: fuz_schema as it is imported against the interpreted libraries, compiled
				against the compiled and AOT ones, and its AOT guards against every library's guard. Each
				chart's footer says what qualifies that chart alone, and
				<a href="#the-libraries">the table under the charts</a> says what qualifies a library's
				figures in more than one.
			</p>
			<div class="charts">
				{#each benchmarks.charts as chart (chart.row.key)}
					<BenchmarksChart
						columns={chart_columns.filter((column) => chart.columns.includes(column.id))}
						row={chart.row}
						title={chart.title}
						note={chart.note}
						about={chart.about}
						href="{resolve('/docs/benchmarks')}#{docs_slugify(
							BENCHMARK_SECTION_TITLES[chart.section]
						)}"
					/>
				{/each}
			</div>
			<h3 id="the-libraries">The libraries</h3>
			<table>
				<thead>
					<tr>
						<th scope="col">library</th>
						{#if tiered}<th scope="col">kind</th>{/if}
						<th scope="col">what was measured, and what qualifies it in more than one chart</th>
					</tr>
				</thead>
				<tbody>
					{#each benchmarks.columns as column (column.id)}
						<tr>
							<th scope="row">{column.label}</th>
							{#if tiered}<td>{column.tier ? TIER_NAMES[column.tier] : ''}</td>{/if}
							<td>
								<small>
									{#each [
										...(column.note ? [column.note] : []),
										...(shared.get(column.id) ?? [])
									] as text (text)}
										<BenchmarksText {text} />{' '}
									{/each}
								</small>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</section>
	{/if}
</main>

<style>
	main {
		display: flex;
		flex-direction: column;
		align-items: center;
		margin: 0 auto;
	}
	/* a library's name leads its row, on one line */
	th[scope='row'] {
		text-align: left;
		white-space: nowrap;
	}
	/* two charts side by side where they fit, one per line where they don't */
	.charts {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 36rem), 1fr));
		column-gap: var(--space_xl5);
	}
</style>
