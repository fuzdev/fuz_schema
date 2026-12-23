---
'@fuzdev/fuz_schema': patch
---

fix: the readers of `introspect.ts` end on a schema that comes back to itself

- `unwrap_schema`, `resolve_schema_meta`, `get_schema_entries`, `get_schema_fields`, and `format_schema_type` of an object throw an `Error` where they ran out of memory, as on `const L = lazy(() => optional(L))`
- `format_schema_type` throws the same `Error` on a `lazy` that leads only to `lazy`, as `const A = lazy(() => A)`, where it overflowed the stack
- `collect_schema_meta` calls a `lazy`'s function once, so one that builds a new schema each call no longer overflows the stack
