---
"@clicklore/annotate": patch
---

`withClicklore()` accepts a config annotated as `const nextConfig: NextConfig` without
`satisfies NextConfig`. The published declarations still do not import `next`.
