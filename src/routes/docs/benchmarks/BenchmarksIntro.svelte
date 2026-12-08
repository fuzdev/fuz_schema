<script lang="ts">
	import { docs_slugify } from '@fuzdev/fuz_ui/docs_helpers.svelte.ts';

	import { format_list } from './benchmark_format.ts';
	import { BENCHMARK_SECTION_TITLES } from './benchmark_sections.ts';
	import { to_maintained_columns, type MatrixColumn } from './benchmark_matrix.ts';
	import BenchmarksLabel from './BenchmarksLabel.svelte';

	const {
		columns
	}: {
		/** The roster as columns, in its order. */
		columns: ReadonlyArray<MatrixColumn>;
	} = $props();

	// this library as it is imported, which its modes are columns of, and every other library
	const subject = $derived(to_maintained_columns(columns).libs[0]!);
	const compared = $derived(columns.filter((column) => !column.by_maintainer));
</script>

<p>
	This page compares <BenchmarksLabel column={subject} /> with
	{format_list(compared.map((column) => column.label))}. Its maintainer wrote these benchmarks, so
	it is marked wherever it is named, and
	<a href="#{docs_slugify(BENCHMARK_SECTION_TITLES.method)}">how every number was measured</a> is
	published with them.
</p>
