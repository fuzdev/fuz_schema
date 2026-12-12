import type { Task } from '@fuzdev/gro';
import { fs } from '@fuzdev/gro/fs.ts';

import { update_differential_sides } from './differential_sides.ts';

/** `gro task --allow-write=src/test src/test/update_differential_sides.task.ts`, the grant flag being what gro's binary needs. */
export const task: Task = {
	summary:
		'generate differential_sides.json, whose side this library is on where zod and valibot disagree',
	run: async ({ log }) => {
		const dir = await fs.open_dir(import.meta.dirname);
		log.info(
			(await update_differential_sides(dir))
				? 'wrote differential_sides.json'
				: 'differential_sides.json is up to date'
		);
	}
};
