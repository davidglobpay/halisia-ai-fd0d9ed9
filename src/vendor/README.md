# Vendored libraries

Copied unchanged from their MIT-licensed sources (each folder keeps its
LICENSE), because the app's lockfile cannot change from this workflow.
Only these edits were made:

- **three-mesh-bvh** v0.9.18 (`src/` of https://github.com/gkjohnson/three-mesh-bvh):
  the `webgpu/` and `workers/` folders are left out (not used), and the
  `*.generated.js` / `*_indirect.generated.js` files are produced from the
  `*.template.js` files exactly as the library's `rollup-templating.config.js`
  does (its `@if INDIRECT` / `@else` / `@endif` and `@echo INDIRECT_STRING`
  directives).
- **three-gpu-pathtracer** v0.0.24 (`src/` of https://github.com/gkjohnson/three-gpu-pathtracer):
  `utils/UVUnwrapper.js` is left out (it needs `xatlas-web`, not used), and
  imports of `three-mesh-bvh` point at the copy above.

To update, replace the folders from the new release and repeat those edits.
