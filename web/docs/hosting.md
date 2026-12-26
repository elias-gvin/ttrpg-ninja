# Hosting and releases for TTRPG.Ninja

On 20 December 2026 the GM chose Cloudflare Pages for [Q15 and G17](wishes.md).
The [GitHub repository](https://github.com/elias-gvin/ttrpg-ninja) connects directly to the Pages project `ttrpg-ninja`.

| Branch | Address | Purpose |
| --- | --- | --- |
| `develop` | [develop.ttrpg-ninja.pages.dev](https://develop.ttrpg-ninja.pages.dev/) | Development and public testing. App changes trigger a preview. |
| `main` | [ttrpg-ninja.pages.dev](https://ttrpg-ninja.pages.dev/) | Tagged releases. Use this origin for games, invitations and OBS. |

## Publishing a change

**Deploy from develop** means publish to the test site. Push the candidate to `origin/develop`. Keep the retired `test` branch deleted.

| Change in a push to `develop` | Ordinary Pages build |
| --- | --- |
| Any file under `web/app/` other than Markdown, including code mixed with docs | Yes |
| Only Markdown, even `web/app/README.md` | No |
| Only project notes, CI files outside the app, `web/chromium-music/` or `web/linux-music/` | No |

Pages uses the changed paths across the push. A `docs:` commit that edits app code still triggers a build. [Cloudflare can bypass the filter](https://developers.cloudflare.com/pages/configuration/build-watch-paths/) for empty changes, 20 or more commits, or 3,000 or more changed files. Manual rebuilds also bypass it.

Verify the commit, status and preview alias with `cf pages deployments list --project-name ttrpg-ninja --env preview`. Check the [player and GM flows](playtest.ru.md) in a disposable game. Record the tested SHA. After a skipped push the preview can legitimately point to an earlier commit. To request a fresh build of the current remote head explicitly, run `cf pages deployments create ttrpg-ninja --branch develop`.

### Conventional Commits

Follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/). Use `type: summary` or `type(scope): summary`. A breaking change can use `!` immediately before the colon, as in `feat(protocol)!: require the new invitation format`. Explain the migration in the body.

The [title check](../../ci/commit-msg) accepts `build`, `chore`, `ci`, `docs`, `feat`, `fix`, `perf`, `refactor`, `revert`, `style`, `test` and `ui`. Examples include `fix(chat): wrap long filenames` and `docs: explain music setup`. Keep the scope short and omit spaces. Merge commits are exempt.

Install the local check from the repository root in each clone. This preserves existing hooks, including Git LFS. If `commit-msg` already exists, integrate the check with that hook.

```sh
hook=$(git rev-parse --git-path hooks/commit-msg)
mkdir -p "$(dirname "$hook")"
test ! -e "$hook" && test ! -L "$hook" && install -m 755 ci/commit-msg "$hook"
ci/test
```

The hook rejects a bad title before commit. [GitHub Actions](../../.github/workflows/ci.yml) checks the range of new commits on pushes and pull requests. A failed check is visible after a push. Pages starts independently on `develop`. Releases recheck all non-merge commits since `main`. Run `ci/commit-msg --range origin/main HEAD` locally to check that range.

### Production releases

Only release between games on an explicit production request. Use the exact SHA tested on `develop`, even if newer work has landed. Choose a fresh stable version. For example, with `tested_sha` set to the verified commit and `v1.2.3` replaced by the agreed version, run

```sh
git fetch origin --tags
git merge-base --is-ancestor "$tested_sha" origin/develop &&
  git merge-base --is-ancestor origin/main "$tested_sha" &&
  git tag -a v1.2.3 "$tested_sha" -m 'Release v1.2.3' &&
  git push origin refs/tags/v1.2.3
```

1. A [tag push](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#onpushbranchestagsbranches-ignoretags-ignore) matching `v*` starts CI. [Release checks](../../ci/release) accept only stable `vMAJOR.MINOR.PATCH` tags without leading zeros. Lightweight and annotated tags work. The commit must be in `origin/develop` and allow a fast-forward from `origin/main`.
2. Actions checks the titles, runs `ci/test` in a temporary repository and runs `npm ci` and `npm run verify` in `web/app`. A separate `browser` job runs `npm run test:browser` on pull requests, tags and `develop`. It reports only: the release does not wait for it. Add it to the `needs` of `release` once it has stayed green on the runner. Only the promotion job for a newly created tag gets write access. It rechecks the tag and fast-forwards `main`. Avoid direct pushes to `main` and never move a release tag.
3. Pages applies the same path filter on `main`. For a production build it checks the exact checkout against the remote version tags. If the tag lookup fails or the commit has no stable tag, the build fails. A release with no watched changes can advance Git without rebuilding the site.
4. Check Actions, then run `cf pages deployments list --project-name ttrpg-ninja --env production` and open the stable URL. A green promotion job confirms the Git update only. Confirm the deployed SHA before announcing a site release.

**After the release that publishes backup to the GM.** Let every permanent player sit down once with a new personal link, and check in **Game settings → Files & Storage** that each seat shows a backup. In the release after that, set `removeOldCopies: true` in [config.js](../app/public/config.js). Each browser then deletes the copies of other people’s files that peer sync left in it. This cannot be undone.

If a build fails, the previous successful build stays live. Check Actions and the Pages log. Retry a transient failure at the failed step. For a code fix, repeat the preview and release with a fresh version.

### Moving from the old test site

The GM retired the separate `test` branch on 20 December 2026. Cloudflare derives the [preview alias](https://developers.cloudflare.com/pages/configuration/preview-deployments/) from the branch name. The old [test address](https://test.ttrpg-ninja.pages.dev/) no longer receives updates. Use the `develop` address above for new rehearsals. Browser storage and device permissions are separate for each address. Reopen any test folder explicitly and copy fresh test invitations and OBS links from the new address. The stable address stays the same.

### Checking a transport change

After a successful preview build, run this separately from the Pages build in `web/app` with Chromium installed.

```sh
npm run test:live -- https://develop.ttrpg-ninja.pages.dev/
```

The check uses real VDO.Ninja signalling with a disposable game, synthetic media and separate browser profiles. Verify guest approval, cancellation and confirmation of a seat move, retention of the old draft, and an attachment sent and deleted on the new device. Record the checked commit and any service interruption. Keeping this check separate lets local tests and builds run when signalling is unavailable. Run `npm run build && npm run test:live` for the same check on the local build.

### Pages configuration

Pages uses [branch controls](https://developers.cloudflare.com/pages/configuration/branch-build-controls/) to limit automatic previews to `develop`. The production branch is `main`.

| Pages setting | Value |
| --- | --- |
| Root directory | `web/app` |
| Build watch paths, relative to the repository | Include `web/app/*`, exclude `*.md` |
| Build command | `bash ../../ci/release pages && npm run verify` |
| Output directory | `dist` |

Pages runs test files one at a time to reduce contention during the Markdown timing checks. Their 200 ms threshold stays in place. The layout test can exceed five seconds on a shared builder, so Pages allows up to 20 seconds per test. All tests must pass before the build runs.

Pages serves [static assets](https://developers.cloudflare.com/pages/functions/pricing/) from `dist/`. Keep game folders, invitation keys, logs and recordings off the web host. VDO.Ninja continues to provide signalling and relay services when needed.

## Optional custom domain

The free addresses above need no domain purchase. The following options are saved for later. Moving to a new origin would require updating invitations and OBS links and planning how to access existing browser storage.

| Purpose | Proposed setup | Reason |
| --- | --- | --- |
| Registration | [Porkbun](https://porkbun.com/tld/ninja) for `ttrpg.ninja` if available | Check the renewal price before buying. The registrar [allows nameserver changes](https://kb.porkbun.com/article/22-how-to-change-nameservers), so moving DNS providers does not require transferring the domain. |
| DNS and HTTPS | Cloudflare DNS and [Pages custom domains](https://developers.cloudflare.com/pages/configuration/custom-domains/) | Keep the existing Pages project and add a domain. |
| Stable site | `ttrpg.ninja` from `main` | Use a short address for invitations and OBS. |
| Testing | `dev.ttrpg.ninja` from `develop` | Keep test traffic and browser storage separate. |
| Public docs | Optional `docs.ttrpg.ninja` | [E07](wishes.md#documentation-and-support) tracks the site. Publish only material intended for players and GMs. |

The earlier hosting option was [Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) with [Workers Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/). Pages already provides the two desired addresses.

## Optional project email

If a [Proton Mail custom domain](https://proton.me/support/custom-domain-cloudflare) slot is available, add `ttrpg.ninja` in Proton Mail and enter the mail records in Cloudflare DNS. A project address such as `feedback@ttrpg.ninja` could serve **Report a problem** through `feedback.email` in [public/config.js](../app/public/config.js). The address would be public. Mail setup is independent of the web deployment.
