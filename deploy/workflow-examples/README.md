# Optional workflow proposals

These are reference templates. The active verification and static Pages workflows live in `.github/workflows/`. The image and Release workflow remains a proposal. Do not give the routine code-push credential additional access.

- `enhanced-ci.yml`: original template for the active Node, web, Python coverage, and Compose checks.
- `demo-pages.yml`: original template for manually dispatching the static, offline demo (default branch only).
- `release.yml`: publish exact-version images and a GitHub release after a
  semantic version tag. Do not tag a commit until CI and packaging pass.
