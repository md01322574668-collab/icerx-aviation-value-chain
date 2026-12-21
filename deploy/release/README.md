# Release workflow proposal

The live GitHub Actions definitions are in `.github/workflows/`: verification
and static Pages. `release.workflow.yml.example` is a deliberately inactive
proposal for exact-version images and a GitHub Release. Do not install it in
`.github/workflows/`, publish GHCR packages, or create a release tag without
a separate decision about package visibility and release authorization.

Before enabling publication, validate the image contracts and reviewed commit
through the existing CI. Repository/project version labels are independent of
the Python package's compatibility schedule.
