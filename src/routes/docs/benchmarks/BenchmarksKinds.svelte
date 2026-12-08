<script lang="ts">
	import { format_list } from './benchmark_format.ts';
	import type { MatrixColumn } from './benchmark_matrix.ts';

	const {
		columns
	}: {
		/** The roster as columns, in its order. */
		columns: ReadonlyArray<MatrixColumn>;
	} = $props();

	// The libraries by how each runs a schema, where the file's roster says: one from
	// before it did names none, and the text then says the kinds without them.
	const to_labels = (tier: MatrixColumn['tier']): Array<string> =>
		columns.filter((column) => column.tier === tier).map((column) => column.label);
	const kinds = $derived(
		[
			{
				name: 'Interpreted',
				labels: to_labels('interpreted'),
				text: 'These walk the schema for every input.'
			},
			{
				name: 'Compiled',
				labels: to_labels('compiled'),
				text: 'These compile the schema to code as the program starts, to check valid input faster, which costs bytes, memory, and time to compile.'
			},
			{
				name: 'AOT',
				labels: to_labels('aot'),
				text: "These compile the schema ahead of time, as the program is built, so nothing compiles as it runs. Each schema's code ships in the bundle, so an AOT bundle grows by more with each schema than the other kinds' do: the scenarios here are few and small, which favors it."
			}
		].filter((kind) => kind.labels.length)
	);
</script>

<!-- which libraries interpret a schema and which compile one, and when: a figure of
	one kind beside a figure of another is not like for like, and no number says so -->
{#if kinds.length > 1}
	<ul>
		{#each kinds as kind (kind.name)}
			<li><strong>{kind.name}</strong>: {format_list(kind.labels)}. {kind.text}</li>
		{/each}
	</ul>
{:else}
	<p>
		Some interpret a schema, walking it for every input, as fuz_schema does as it is imported. The
		others compile one to code, as the program starts or ahead of time, as it is built, which costs
		bytes, memory, and time to compile, and runs faster after on valid input.
	</p>
{/if}
