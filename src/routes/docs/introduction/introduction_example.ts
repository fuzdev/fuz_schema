/**
 * The example the introduction shows, which is the README's first:
 * `src/test/site_render.test.ts` holds the two to one text.
 *
 * @module
 */

/** A schema, its types, and a parse, as the README's opening has them. */
export const INTRODUCTION_EXAMPLE = [
	"import * as s from '@fuzdev/fuz_schema/schema.ts';",
	'',
	'const User = s.object({',
	'\tname: s.pipe(s.string, s.min_length(1)),',
	'\tage: s.optional(s.number),',
	"\trole: s.with_default(s.literals(['user', 'admin']), 'user')",
	'});',
	'type User = s.Infer<typeof User>;',
	'type UserInput = s.InferInput<typeof User>; // what a parse takes: `role` may be left out',
	'',
	'const result = s.parse(User, input);',
	'if (result.ok) result.value;',
	'else result.issues; // [{kind, expected, received, path, message}]'
].join('\n');
