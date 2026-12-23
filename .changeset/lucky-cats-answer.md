---
'@fuzdev/fuz_schema': patch
---

fix: a compiled function that runs out of stack asks the interpreter in more cases

- in Firefox, `compile_guard` and `compile_parse` threw an `InternalError` on input nested at depths where `is` and `parse` answer
- a schema with no `lazy` that chains thousands of objects could throw a `RangeError` where `is` and `parse` answer, in any engine
- in a schema of more than `COMPILE_MAX_DEPTH` schemas, a `RangeError` your own `check` throws now has the interpreter run too, as in one with a `lazy`
