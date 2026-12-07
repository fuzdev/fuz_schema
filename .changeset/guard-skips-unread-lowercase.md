---
'@fuzdev/fuz_schema': patch
---

perf: a compiled guard skips a trailing `to_lower_case` whose output nothing reads

- `compile_guard` and `to_guard_source` leave out a `to_lower_case` that ends a `pipe` after a `string`, as a lowercase string can't change a guard's verdict
- the step still runs where no `string` step comes first, as the interpreter throws there on a value that is no string
