# Caller file filters

Open this directory in the Extension Development Host and let clangd index it.
Run **Show Callers** on the definition of `filter_target` in
`src/production.cpp`. Match workspace-relative paths with forward slashes.

| Files to include | Files to exclude | Expected callers |
| --- | --- | --- |
| (empty) | (empty) | `production_caller`, `generated_caller`, `test_caller` |
| `^src/` | (empty) | `production_caller`, `generated_caller` |
| (empty) | `^tests/` | `production_caller`, `generated_caller` |
| `^src/` | `^src/generated[.]cpp$` | `production_caller` |
| (empty) | `^src/\|_test[.]cpp$` | No caller nodes |

The test caller has two calls on the same line. Both call sites should be visible
with distinct column numbers when its node is shown.

After applying a valid filter, enter `[` in either field. The panel should report
an invalid regular expression and keep the last valid result.
