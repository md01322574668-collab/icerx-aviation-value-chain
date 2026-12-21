# Optional workflow proposals

These are reviewed configuration examples, not active GitHub workflows. The
current repository still runs its existing Python verification. Enabling
these examples requires separate approval and a credential with workflow
write permissions; never broaden the routine code-push credential just to
apply them.

- `enhanced-ci.yml`: Node agent/MCP tests, web build, Python coverage and
  Docker Compose smoke; install as `.github/workflows/ci.yml`.
- `demo-pages.yml`: manually dispatch to publish static, offline demo assets.
  Enable GitHub Pages with Actions as the source first.
- `release.yml`: publish exact-version images and a GitHub release after a
  semantic version tag. Do not tag a commit until CI and packaging pass.
