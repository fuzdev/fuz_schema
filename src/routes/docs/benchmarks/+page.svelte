<script lang="ts">
	// the classes this page's components share, which scoped `<style>` can't reach
	// across, imported here so they ship with this route and not with every one
	import './benchmarks.css';

	import { page } from '$app/state';
	import Details from '@fuzdev/fuz_ui/Details.svelte';
	import TomeContent from '@fuzdev/fuz_ui/TomeContent.svelte';
	import TomeLink from '@fuzdev/fuz_ui/TomeLink.svelte';
	import TomeSection from '@fuzdev/fuz_ui/TomeSection.svelte';
	import TomeSectionHeader from '@fuzdev/fuz_ui/TomeSectionHeader.svelte';
	import { DOCS_PATH } from '@fuzdev/fuz_ui/docs_helpers.svelte.ts';
	import { site_context } from '@fuzdev/fuz_ui/site.svelte.ts';
	import { tome_get_by_slug } from '@fuzdev/fuz_ui/tome.ts';

	import { format_bytes, format_ns, format_percent } from './benchmark_format.ts';
	import {
		ALLOCATION_TOLERANCE,
		BENCHMARK_SECTION_TITLES as TITLES,
		HEAP_FURTHER_TOLERANCE_BYTES,
		HEAP_TOTAL_TOLERANCE_BYTES,
		SIZE_MEASURES,
		to_allocation_groups,
		to_coldstart_groups,
		to_creation_group,
		to_harvest_sets,
		to_heap_groups,
		to_lib_columns,
		to_run_call_floor,
		to_section_data,
		to_growth_groups,
		to_guard_only_libs,
		to_guard_size_group,
		to_size_group,
		to_survey_columns,
		to_survey_groups,
		to_survey_summary,
		to_time_groups,
		to_time_stand_ins,
		to_types_group,
		type BenchmarkSectionId
	} from './benchmark_sections.ts';
	import { format_run_regime } from './benchmark_provenance.ts';
	import { to_headline_charts } from './benchmark_headline.ts';
	import BenchmarksChart from './BenchmarksChart.svelte';
	import BenchmarksIntro from './BenchmarksIntro.svelte';
	import BenchmarksKinds from './BenchmarksKinds.svelte';
	import BenchmarksLegend from './BenchmarksLegend.svelte';
	import BenchmarksProvenance from './BenchmarksProvenance.svelte';
	import BenchmarksSurveySummary from './BenchmarksSurveySummary.svelte';
	import BenchmarksText from './BenchmarksText.svelte';
	import BenchmarksTable from './BenchmarksTable.svelte';
	import type { PageProps } from './$types.js';

	// the `/docs` index renders this component with no props, as it does every tome
	const { data }: Partial<PageProps> = $props();

	const LIBRARY_ITEM_NAME = 'benchmarks';

	const tome = tome_get_by_slug(LIBRARY_ITEM_NAME);
	const site = site_context.get();

	// the `/docs` index renders every tome, so there this one is a link to itself
	const at_root = $derived(page.url.pathname === DOCS_PATH);

	const results = $derived(data?.benchmarks.results ?? null);
	const columns = $derived(results ? to_lib_columns(results.meta.libs) : []);
	// the columns of a table of what a parse costs: a library with no parse is a guard,
	// which beside a parse would read as the same work, so it is in the tables of guards alone
	const guard_only = $derived(results ? to_guard_only_libs(results) : []);
	const parse_columns = $derived(columns.filter((column) => !guard_only.includes(column.id)));

	// the charts that open each section, the landing page's among them
	const charts = $derived(results ? to_headline_charts(results) : []);

	const size_groups = $derived(
		results ? SIZE_MEASURES.flatMap((measure) => to_size_group(results, measure) ?? []) : []
	);
	const guard_size_group = $derived(results ? to_guard_size_group(results) : null);
	const growth = $derived(results ? to_growth_groups(results, 'parse') : null);
	const guard_growth = $derived(results ? to_growth_groups(results, 'guard') : null);
	// a file with no growth of guards shows a guard's growth beside the parses', where it is
	// the one figure of how a written guard grows
	const growth_columns = $derived(guard_growth ? parse_columns : columns);
	const time_groups = $derived(results ? to_time_groups(results) : []);
	const time_stand_ins = $derived(results ? to_time_stand_ins(results) : []);
	const run = $derived(results && to_section_data(results, 'run'));
	const coldstart_groups = $derived(results ? to_coldstart_groups(results) : []);
	const coldstart = $derived(results && to_section_data(results, 'coldstart'));
	const creation_group = $derived(results && to_creation_group(results));
	const allocation_groups = $derived(results ? to_allocation_groups(results) : []);
	const allocations = $derived(results && to_section_data(results, 'allocations'));
	const heap_groups = $derived(results ? to_heap_groups(results) : []);
	const types_group = $derived(results && to_types_group(results));
	const types = $derived(results && to_section_data(results, 'types'));
	const survey = $derived(results && to_section_data(results, 'survey'));
	const survey_columns = $derived(results ? to_survey_columns(results) : []);
	const survey_groups = $derived(results ? to_survey_groups(results) : []);
	const harvest_sets = $derived(results ? to_harvest_sets(results) : []);

	// the method, in the repository the site is of
	const docs_url = $derived(`${site.repo_url}/blob/main/docs/benchmarks.md`);
	const results_url = $derived(`${site.repo_url}/blob/main/results/latest.json`);
</script>

<!-- a section's charts, before its tables: the landing page's, and every other of the
	section. The tables under them print the roster's notes, so the charts don't -->
{#snippet section_charts(section: BenchmarkSectionId)}
	{@const of_section = charts.filter((chart) => chart.section === section)}
	{#if of_section.length}
		<div class="benchmarks-charts">
			{#each of_section as chart (chart.row.key)}
				<BenchmarksChart
					columns={columns.filter((column) => chart.columns.includes(column.id))}
					row={chart.row}
					title={chart.title}
					note={chart.note}
					about={chart.about}
					notes={false}
				/>
			{/each}
		</div>
	{/if}
{/snippet}

<TomeContent {tome} class={at_root ? '' : 'benchmarks-wide'}>
	{#if at_root}
		<section>
			<p>
				The <TomeLink slug="benchmarks" /> compare this library's size, startup, memory, and speed
				with Valibot, Valita, Zod, Zod Mini, TypeBox, Sury, and ArkType.
			</p>
		</section>
	{:else if !results}
		<section>
			<p>
				<strong>No run is published yet.</strong>
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
				<a href={docs_url}>The method</a> says what each benchmark measures and how to run it.
			</p>
		</section>
	{:else}
		<section>
			<BenchmarksIntro {columns} />
			<p>The libraries differ in how each runs a schema:</p>
			<BenchmarksKinds {columns} />
			<p>
				Each section's summary charts are geometric means over the tables under them. Each number's
				ratio is to the least in its row: <code>2.00×</code> is twice as slow or twice as large.
				Hover a number to compare its row against that library instead, and click or tap it to keep
				that.
			</p>
			<ul>
				<li>
					<code>≈</code> marks a ratio inside what the two numbers range over, and <code>~</code>
					one with a time at the call floor. Neither is a difference, and each is colored as level
					whatever it reads. The row's least is marked <code>≈</code> too where another number is
					level with it: the readings don't tell the two apart.
				</li>
				<li>
					<code>±</code> beside a number is its spread, and two numbers of a row range over their
					two spreads together. A geometric mean has a band under it in place of a spread, from the
					mean of its rows' least readings to the mean of their most, and two means whose bands
					overlap are level.
				</li>
				<li>
					A number that can't be ranked, like a zero or a time too small to tell from none, leaves
					its row with no ratios and no tint until a library is hovered or tapped.
				</li>
				<li>Bytes are in decimal units throughout: <code>1 kB</code> is 1,000 bytes.</li>
			</ul>
			<BenchmarksLegend />
		</section>

		<TomeSection>
			<TomeSectionHeader text={TITLES.size} />
			{@render section_charts('size')}
			<p>
				Each figure is what a library adds to a page that validates one thing: an entry that imports
				one scenario's schema and calls it, bundled and
				minified{results.meta.tools.rolldown ? ` by Rolldown ${results.meta.tools.rolldown}` : ''},
				then compressed.
			</p>
			{#each size_groups.slice(0, 1) as group (group.key)}
				<BenchmarksTable
					columns={parse_columns}
					groups={[group]}
					heading="scenario"
					label="Bundle size by scenario and library, {group.label.toLowerCase()}"
					bars
					about={['bundle']}
				>
					{group.label}, in bytes. Bytes of a bundle are exact, so any gap is a difference.
				</BenchmarksTable>
			{/each}
			{#if guard_size_group}
				<p>
					A page that only asks whether a value matches ships a guard: each library's own, for the
					same schemas, the one its guard rows time. Most libraries' guards reach the code their
					parse does. A guard written ahead of time ships none of the library unless its schema has
					a format action, which none here does, and grows by more with each schema it writes out.
				</p>
				<BenchmarksTable
					{columns}
					groups={[guard_size_group]}
					heading="scenario"
					label="Bundle size of a guard by scenario and library, minified and gzipped"
					bars
					about={['bundle']}
				>
					{guard_size_group.label}, in bytes. Bytes of a bundle are exact, so any gap is a
					difference.
				</BenchmarksTable>
			{/if}
			{#if growth}
				<p>
					Each row bundles every scenario up to its own. A library's own code is paid once, and each
					schema adds its definition, or for an AOT library the code written for it, so the order
					changes where one library grows faster than another.
				</p>
				<BenchmarksTable
					columns={growth_columns}
					groups={[growth.totals]}
					heading="scenarios"
					label="Bundle size by scenarios held and library, minified and gzipped"
					bars
					about={['bundle']}
				>
					{growth.totals.label}, in bytes.
				</BenchmarksTable>
				<Details summary="What each scenario added">
					<BenchmarksTable
						columns={growth_columns}
						groups={[growth.steps]}
						heading="scenario added"
						label="Bundle bytes each scenario added, by library, minified and gzipped"
					>
						{growth.steps.label}, in bytes, the first row the scenario alone.
					</BenchmarksTable>
				</Details>
			{/if}
			{#if guard_growth}
				<Details summary="How a bundle of guards grows">
					<BenchmarksTable
						{columns}
						groups={[guard_growth.totals, guard_growth.steps]}
						heading="scenarios"
						label="Bundle size of guards by scenarios held and library, minified and gzipped"
						about={['bundle']}
					>
						The same for each library's guards, in bytes: the totals, then what each scenario added.
					</BenchmarksTable>
				</Details>
			{/if}
			<Details eager summary="The same in brotli's bytes, and uncompressed">
				{#each size_groups.slice(1) as group (group.key)}
					<BenchmarksTable
						columns={parse_columns}
						groups={[group]}
						heading="scenario"
						label="Bundle size by scenario and library, {group.label.toLowerCase()}"
					>
						{group.label}, in bytes.
					</BenchmarksTable>
				{/each}
			</Details>
			<aside>
				<p>Notes:</p>
				<ul>
					<li>
						Most of a small bundle is the library's own code, paid once, so a ratio narrows as an
						app defines more schemas: <code>app</code> is several distinct schemas in one bundle,
						where every other scenario is one.
					</li>
					<li>
						The libraries do different amounts: a smaller bundle is fewer bytes for these scenarios,
						not the same features in fewer bytes.
					</li>
				</ul>
			</aside>
		</TomeSection>

		<TomeSection>
			<TomeSectionHeader text={TITLES.time} />
			{@render section_charts('time')}
			<p>
				A warm parse of each scenario: on its valid input, on its invalid input, and as a guard,
				which only answers whether the valid input matches.
				{#if run}{format_run_regime(run)}{/if}
				A time is the median of its passes, and the <code>±</code> beside it is half of what they
				range over.
			</p>
			<BenchmarksTable
				{columns}
				groups={time_groups}
				heading="scenario"
				label="Parse time by scenario and library"
				about={['valid', 'invalid', 'guard', 'issues']}
			>
				Time per call. Each group leads with a geometric mean over the scenarios every library has a
				figure for.
				{#each time_stand_ins as stand_in (stand_in.text)}
					<BenchmarksText text={stand_in.text} />{' '}
				{/each}
			</BenchmarksTable>
			<aside>
				<p>Notes:</p>
				<ul>
					<li>
						The invalid input is timed twice: with its issues read and counted, so each library has
						found every failure and where it is, and with them unread, which is what a caller that
						only branches on failure pays. A library that works its issues out when they are read
						has built none by then. An issue's text is in neither.
					</li>
					{#if run}
						<li>
							Every figure has a call in it: a function that does nothing took
							{format_ns(run.call.min_ns)} to {format_ns(run.call.max_ns)} through the loop the rows
							are timed in, across the processes. A time at or under
							{format_ns(to_run_call_floor(run))}, twice the slowest of those, is at the call floor
							and mostly the call: its ratio is marked <code>~</code>, and a scenario with such a
							time is in no mean.
						</li>
					{/if}
				</ul>
			</aside>
		</TomeSection>

		<TomeSection>
			<TomeSectionHeader text={TITLES.coldstart} />
			{@render section_charts('coldstart')}
			<p>
				Cold start is what a fresh Node process pays before it validates anything: one process per
				sample, in stages that each include the ones before, timed inside the process from its
				module's first line{#if coldstart}, as the median of {coldstart.samples} samples{/if}. A
				bundled entry is the minified chunk a bundler makes of one scenario, and an unbundled one
				imports the package from <code>node_modules</code>, as a server without a bundler does.
			</p>
			<BenchmarksTable
				columns={parse_columns}
				groups={coldstart_groups}
				heading="work inside a fresh process"
				label="Cold start by scenario, form of entry, and library"
				fold
				about={['coldstart']}
			>
				Each group shows the work up to a first parse. Open one for every stage, the parses after
				the first, and what the process added over a bare one. A figure is the median of its samples
				and is compared by half of their p10 to p90 band, the <code>±</code> beside it.
			</BenchmarksTable>
			{#if creation_group}
				<BenchmarksTable
					columns={parse_columns}
					groups={[creation_group]}
					heading="scenario"
					label="Time to build a schema by scenario and library"
					about={['creation']}
				>
					Building a scenario's schema again and again in a warm process, timed once in each of the
					allocation benchmark's processes.
					{#if allocations && allocations.processes > 1}
						A time is the median of {allocations.processes} processes per library, and the
						<code>±</code> beside it is half of what they range over: two times are compared by
						their spreads, as times of passes are.
					{:else}
						One timing has no measure of what it ranges over, so the figures are shown and not
						compared.
					{/if}
				</BenchmarksTable>
			{/if}
			<aside>
				<p>Notes:</p>
				<ul>
					<li>
						A library that compiles a validator pays for it here, when the schema is built or on its
						first parse.
					</li>
					<li>
						The whole process over a bare one is read against the bare process's own band: an
						addition inside it can't be told from zero, and is not ranked.
					</li>
					<li>
						The parses after the first and the peak memory over a bare process are each compared by
						the band of their own samples.
					</li>
					<li>
						Each build adds one optional key to the scenario's schema, so every build is a distinct
						definition no library can reuse, though nearly alike ones still share what a library or
						the engine shares. <code>string</code> and <code>union</code> have no object to add a
						key to, so they build one definition repeatedly. An AOT library builds no schema as the
						program runs, so it has no figure.
					</li>
				</ul>
			</aside>
		</TomeSection>

		<TomeSection>
			<TomeSectionHeader text={TITLES.memory} />
			{@render section_charts('memory')}
			<p>
				Allocation is the growth of V8's heap across a sample of calls, with no collection forced.
				It is exact for the code the engine runs, but which code that is settles per process, at one
				of a few figures tens of bytes to a couple of kilobytes apart, so a figure is the median of
				fresh processes{#if allocations}, {allocations.processes} per library{/if}.
			</p>
			<BenchmarksTable
				columns={parse_columns}
				groups={allocation_groups}
				heading="scenario"
				label="Heap bytes allocated by scenario and library"
				about={['allocation', 'creation']}
			>
				Heap bytes per call. Two figures are compared by what their processes ranged over, and at
				least {format_percent(ALLOCATION_TOLERANCE)} either side of each, since processes that agree
				can all have settled at one level: two whose ranges overlap are level. Hover a figure for
				its processes' range.
			</BenchmarksTable>
			<p>
				Retained heap is read in a fresh process that builds a scenario's schema, parses once, and
				collects until the heap settles, over a bare process holding the same input. The figures
				depend on Node's version and the machine's architecture.
			</p>
			<BenchmarksTable
				columns={parse_columns}
				groups={heap_groups}
				heading="scenario"
				label="Retained heap by scenario and library"
				about={['heap', 'heap_further']}
			>
				Bytes held. The first group carries each library's own fixed memory, and the second is what
				an app that defines many schemas pays for each. A total is compared with
				{format_bytes(HEAP_TOTAL_TOLERANCE_BYTES)} either side of it and a figure per further schema
				with {format_bytes(HEAP_FURTHER_TOLERANCE_BYTES)}, which is how closely each repeats.
			</BenchmarksTable>
			<aside>
				<p>Notes:</p>
				<ul>
					<li>
						A row with a zero in it has no ratios: nothing is a multiple of zero. A zero is a call
						that allocated nothing, as a check that builds no output can.
					</li>
					<li>A library that returns a copy of its input counts the copy in its bytes.</li>
					<li>
						Every further schema is the scenario's with one more optional key, a distinct definition
						as in the timings of building one. The key and the shapes the engine makes for it add
						about a kilobyte to every library's figure, which narrows the ratios. A figure includes
						the schema's bytecode and machine code, shown alone in the group under it: next to
						nothing for an interpreter, and much of a further schema's cost for a library that
						compiles or ships code. Each schema has parsed once, so the code the engine makes for a
						schema parsed many times is left out.
					</li>
				</ul>
			</aside>
		</TomeSection>

		<TomeSection>
			<TomeSectionHeader text={TITLES.types} />
			<p>
				What each library's types cost the TypeScript
				checker{results.meta.tools.typescript ? ` (${results.meta.tools.typescript})` : ''}:
				<code>tsc</code> over one module of every scenario, and over a file that reads properties of
				the types the schemas infer, as a consumer's code does. The scenarios are small, so this
				ranks the libraries and doesn't predict a large codebase.
			</p>
			{#if types_group}
				<BenchmarksTable
					{columns}
					groups={[types_group]}
					heading="measure"
					label="Type-checking cost by library"
					about={['types']}
				>
					{#if types}
						The reads are <code>{types.reads.join(', ')}</code>.
					{/if}
					Instantiations are exact, so any gap is a difference, and check time is shown and not
					compared.
				</BenchmarksTable>
			{/if}
		</TomeSection>

		<TomeSection>
			<TomeSectionHeader text={TITLES.survey} />
			<p>
				The scenarios give each library one figure for a match and one for a miss, on a few schemas,
				which can hide a library that is ahead or behind on one kind of work. The survey times many
				small shapes, a row for each input of each, and summarizes them by what a parse does.
			</p>
			{#if survey && survey_columns.length}
				<BenchmarksSurveySummary
					rows={to_survey_summary(survey)}
					subject={survey_columns[0]!}
					others={survey_columns.slice(1)}
				/>
				<BenchmarksTable
					columns={survey_columns}
					groups={survey_groups}
					heading="shape and input"
					label="Survey rows by library"
					fold
					about={['valid', 'invalid', 'guard']}
				>
					Every row, time per call, by what its parse does, compared by the spreads of its passes. A
					time at or under {format_ns(survey.call_floor_ns)}, twice what a function that does
					nothing took through the timing loop, is at the call floor.
				</BenchmarksTable>
			{/if}
			<aside>
				<p>Notes:</p>
				<ul>
					<li>
						A shape is written once for each library, and every library must give the verdict each
						input names before anything is timed. A shape a library can't express reads
						<em>no equivalent</em>, and an input it answers otherwise <em>other verdict</em>:
						neither is timed for it.
					</li>
					<li>
						Objects are matched by what they do with a key the schema doesn't name: refuse it, drop
						it, or keep it.
					</li>
				</ul>
			</aside>
		</TomeSection>

		<TomeSection>
			<TomeSectionHeader text={TITLES.harvest} />
			<p>
				A harvested set is a consumer's own schemas and its own data, copied in as a snapshot: the
				schemas as the consumer wrote them, in Valibot or Zod, against the same schemas in this
				library, on that set's documents. Every row is held to one verdict and one output on every
				side before it is measured.
			</p>
			{#each harvest_sets as set (set.name)}
				<TomeSection>
					<TomeSectionHeader text={set.name} />
					<p><BenchmarksText text={set.title} />.</p>
					<BenchmarksTable
						columns={set.columns}
						groups={set.groups}
						heading="row"
						label="The harvested set {set.name} by side"
						fold
						about={['bundle', 'valid', 'invalid', 'allocation']}
					>
						The bundle of a module that parses one document, then time per parse and heap bytes per
						parse over the set's documents, each summarized as a geometric mean over the rows every
						side has a number for. Open a group for its rows. Bundle bytes are exact, times are
						compared by the spreads of their passes, and heap bytes with
						{format_percent(ALLOCATION_TOLERANCE)} either side of each.
					</BenchmarksTable>
					{#if set.asides.length}
						<p>
							<small>
								Not all of a parse here is a library. Timed alone, in a process of their own:
								{#each set.asides as aside, i (aside.name)}
									{i ? '; ' : ' '}{aside.name}, {aside.time} and {aside.bytes}
								{/each}.
							</small>
						</p>
					{/if}
				</TomeSection>
			{/each}
			<aside>
				<p>Notes:</p>
				<ul>
					<li>
						Zod is up to three columns: as it is imported, its interpreter, which is all it has
						where the environment refuses eval, and each root through <code>z.compile</code>.
					</li>
					<li>
						The sets are all from projects of this library's maintainer, not a sample of the
						ecosystem.
					</li>
					<li>
						The sets don't measure fuz_schema's compiled or AOT modes, only the library as it is
						imported.
					</li>
				</ul>
			</aside>
		</TomeSection>

		<TomeSection>
			<TomeSectionHeader text={TITLES.method} />
			<BenchmarksProvenance {results} />
			<ul>
				<li>
					<strong>Bundle bytes and instantiations are exact:</strong> the same sources and tools
					give the same figures on any machine. Allocation and retained heap repeat closely, and the
					tables compare them by how far they repeat.
				</li>
				<li>
					<strong>Times are one machine's.</strong> They come from the machine named above, on one
					version of Node, with nothing pinned or isolated; the provenance above shows its state as
					the run started and ended. Compare the ratios between libraries before the absolute times,
					and read a gap against the spreads beside it: one inside them is not a finding, and one
					just outside is not much of one.
				</li>
				<li>
					<strong>A process holds one library.</strong> A library's figures depend on what its
					process ran before, so each library runs in a process of its own, and each figure is what
					a library takes with the engine's attention to itself.
				</li>
				<li>
					<strong>The scenarios are few and small</strong>, and all but one are synthetic. A test
					holds every library to the same answer on each scenario's inputs, so the rows compare the
					same question, not the same work: what each library builds on the way to its answer
					differs, as the notes above say.
				</li>
				<li><strong>It is V8 only.</strong> No other engine is measured.</li>
			</ul>
			<p>
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
				<a href={docs_url} rel="external">The benchmarks' documentation</a> has the method in full:
				what each script measures, how, and how far to trust each number.
				{#if data?.benchmarks.source === 'published'}
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
					<a href={results_url} rel="external">The results file</a> this page renders is in the
					repository.
				{/if}
			</p>
		</TomeSection>
	{/if}
</TomeContent>
