<script lang="ts">
	import type { Snippet } from 'svelte';
	import Docs from '@fuzdev/fuz_ui/Docs.svelte';
	import { Library, library_context } from '@fuzdev/fuz_ui/library.svelte.ts';

	import { tomes } from './tomes.ts';
	import { library_json } from '#routes/library.ts';

	const {
		children
	}: {
		children: Snippet;
	} = $props();

	const library = new Library(library_json);
	library_context.set(() => library);
</script>

<!-- the menu at the viewport's left edge and the page filling the rest, so one that wants
	the width has it: a page's own content keeps its measure, at the page's left -->
<Docs {tomes} layout="flush">
	{@render children()}
</Docs>

<style>
	/* `body` outweighs the rule of `Docs` that sets the page's width */
	:global(body .docs-shell.app-shell) {
		--docs_content_max_width: none;
	}
</style>
