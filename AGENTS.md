# Releases

Use Conventional Commits, for example `fix(chat): wrap long filenames`. Run `ci/test` when changing commit or release rules.

Use `develop` for development and testing. A request to deploy from `develop` or to test means publish the requested revision to the [test site](https://develop.ttrpg-ninja.pages.dev/) via `origin/develop`. Pages watches `web/app/*` except `*.md`. Expect no deployment for ordinary docs-only or helper-only pushes. Keep the retired `test` branch deleted.

Only an explicit production release request authorizes pushing a new stable `vMAJOR.MINOR.PATCH` tag on a tested commit from `origin/develop`. Let GitHub Actions fast-forward `main`. Do not push `main` directly or move an existing release tag. Verify the deployed commit and site before reporting success. See the [release guide](web/docs/hosting.md).

When interacting with Cloudflare, use the cf CLI unless the project has a Wrangler configuration file.
