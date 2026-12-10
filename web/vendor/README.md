# Vendored libraries

Loaded by `index.html` before core's scripts, as plain scripts (their UMD builds), so there's no build step. Never
edit these files: to upgrade one, replace it with the new version's file (with its `//# sourceMappingURL` comment
taken out) and update this table. `docs/state.md` says how they're used, through `WB.ui`.

| File | Package | Version | From the package's | SHA-256 |
|---|---|---|---|---|
| `preact.js` | preact | 10.29.8 | `dist/preact.umd.js` | `934b1716dd0c9bc6155258230f0d5fed01354fc4525abc120a645b3d295db049` |
| `preact-hooks.js` | preact | 10.29.8 | `hooks/dist/hooks.umd.js` | `bfc448a2a5480d3039af4a1ec75cde2320d2cab16191490f48a221478d71e7fc` |
| `htm.js` | htm | 3.1.1 | `dist/htm.umd.js` | `7a31776e04bd4afde0d4308177d26f377716fcf7e4bd70be590746d6aa594f08` |
| `signals-core.js` | @preact/signals-core | 1.14.5 | `dist/signals-core.min.js` | `657713baba02cd953d1656f3ee1d26f1f32aa921b6949b016cb0912dca01412f` |
| `signals.js` | @preact/signals | 2.11.4 | `dist/signals.min.js` | `8145f58aab2bd388ec499dedbe0c6afb16e0f2696cb828d87c7a4a33128cf1a0` |

Preact 11 ships no UMD build, so it stays on 10 until one is needed.
