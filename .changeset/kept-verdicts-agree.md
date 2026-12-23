---
'@fuzdev/fuz_schema': patch
---

fix: a compiled guard keeps one verdict for an object under a `memo_union`, as `is` does, whether or not the union is handed the key

- an option of your own kind whose answer depends on the key could be asked again where `is` gives back the first answer, as in `object({a: M, b: array(M)})` with one object under both, or with a `meta` of `M` at one of them
