---
'@fuzdev/fuz_schema': patch
---

fix: compiled source no longer grows exponentially where `tagged_union`s share an option

- `compile_guard`, `compile_parse`, and `to_guard_source` wrote what a shared option holds again at every place, which doubled the source at each level of such options
