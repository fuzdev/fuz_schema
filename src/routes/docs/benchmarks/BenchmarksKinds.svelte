<script lang="ts">
	import { format_list } from './benchmark_format.ts';
	import type { MatrixColumn } from './benchmark_matrix.ts';

	const {
		columns
	}: {
		/** The roster as columns, in its order. */
		columns: ReadonlyArray<MatrixColumn>;
	} = $props();

	const to_labels = (tier: MatrixColumn['tier']): string =>
		format_list(columns.filter((column) => column.tier === tier).map((column) => column.label));
</script>

<!-- a figure of one kind beside a figure of another is not like for like, and no number says so -->
<ul>
	<li>
		<strong>Interpreted</strong> — solid bars — {to_labels('interpreted')}. These walk the schema
		for every input.
	</li>
	<li>
		<strong>Compiled</strong> — striped bars — {to_labels('compiled')}. These compile the schema to
		code as the program starts, which checks valid input faster and costs bytes, memory, and compile
		time.
	</li>
	<li>
		<strong>AOT</strong> — striped bars — {to_labels('aot')}. These compile the schema as the
		program is built, so nothing compiles as it runs. Each schema's code ships in the bundle, so an
		AOT bundle grows faster per schema than the others do, and the few small scenarios here favor
		it.
	</li>
</ul>
