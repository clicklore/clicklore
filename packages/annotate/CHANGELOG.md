# @clicklore/annotate

## 0.1.2

### Patch Changes

- 4032709: `withClicklore()` accepts a config annotated as `const nextConfig: NextConfig` without
  `satisfies NextConfig`. The published declarations still do not import `next`.

## 0.1.1

### Patch Changes

- 13e2a9c: Typecheck the Vue adapter without Vue Router installed and the Vite annotation entry point
  without declaration imports from other bundlers.
