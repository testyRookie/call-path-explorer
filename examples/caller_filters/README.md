# Caller file filters

Open this directory in the Extension Development Host and let clangd index it.
Run **Show Callers** on `filter_target` in `src/production.cpp`.

| Files to include | Files to exclude | Expected callers |
| --- | --- | --- |
| (empty) | (empty) | `production_caller`, `generated_caller`, `test_caller` |
| `src` | (empty) | `production_caller`, `generated_caller` |
| `src, tests` | `**/generated.cpp, **/*_test.cpp` | `production_caller` |
| `./src` | `src/generated.cpp` | `production_caller` |
| (empty) | `src, tests` | No caller nodes |

The test caller has two calls on the same line. Both call sites should be visible
with distinct column numbers when its node is shown.
