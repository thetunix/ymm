# Liquid Glass UI: original Switch renderer for YMM

The unmodified upstream source in `upstream/` is pinned to [bilalgursen/liquid-glass, commit 64e81488d06060c6e5d3a4625a25d8fcf31afc0b](https://github.com/bilalgursen/liquid-glass/tree/64e81488d06060c6e5d3a4625a25d8fcf31afc0b), MIT. `Switch.tsx` is preserved to document the visual spec. `adapter.ts` uses its original track, lens, shader, material and spring values directly with YMM's existing checkbox/menu state so no React or UI SDK runtime is needed. The underlying renderer, optical shader and physics are not rewritten. CSS is used only for the ordinary fallback and layout. Original upstream and transitive MIT notices are in `LICENSE` and `public/js/vendor/ymm-liquid-glass-switch.LICENSE.txt`.

Rebuild the local mobile-only bundle from the repository root with the official pinned esbuild CLI:

```sh
npx --yes esbuild@0.25.12 third_party/liquid-glass-control/adapter.ts --bundle --format=esm --target=es2020 --minify --tree-shaking=true --legal-comments=inline --banner:js='/*! Liquid Glass UI Switch renderer — MIT copyright 2026 Bilal Abdullah Gürşen. Pinned upstream 64e81488d06060c6e5d3a4625a25d8fcf31afc0b. See ymm-liquid-glass-switch.LICENSE.txt. */' --outfile=public/js/vendor/ymm-liquid-glass-switch.js
```

The checked-in output makes normal offline packaging independent of npm or CDN access for this renderer. Off-screen controls are not mounted; removed views dispose textures. Runtime uses one shared WebGL2 context. No new React or Tailwind dependency is introduced. Actual platform glass remains unchanged; no attempt is made to overlay UIKit controls over scrolling settings.
