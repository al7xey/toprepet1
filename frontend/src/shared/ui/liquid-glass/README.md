# Liquid Glass UI vendor sources

Pinned upstream: [bilalgursen/liquid-glass @ ce60ac1](https://github.com/bilalgursen/liquid-glass/tree/ce60ac1563d41a28db965233eeb793e6608b7774/src/components/liquid-glass), MIT (see LICENSE).
`glass-layer.tsx`, `engine.ts`, and `dom-snapshot.ts` are the original files unchanged.
The three narrow lint overrides apply only to these upstream originals. No additional npm dependencies.

TopRepet adapts the layer in `new-design/layout/public-header-glass.tsx`: lazy on the signed-out homepage only, no input/form or overlay snapshots, no spring movement, rim or replacement navigation.
Do not update the vendored code without checking the license, browser fallbacks, and `e2e/liquid-glass-header.spec.ts`.
