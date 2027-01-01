# Automatic releases

[中文](../CD.md) | English

When you publish a GitHub Release, a workflow builds the program and uploads it to the server over SSH (SFTP). The bot then replaces itself and restarts.
The bot can also download the package from the Release itself, without SSH; see [Let the bot download it](#let-the-bot-download-it).
First installation and daily operation are in [Operations and deployment](./OPERATIONS.md).

Workflow files: [`cd-ssh.yml`](../../.github/workflows/cd-ssh.yml), [`ci.yml`](../../.github/workflows/ci.yml), [`docs-guard.yml`](../../.github/workflows/docs-guard.yml), [`security-audit.yml`](../../.github/workflows/security-audit.yml).

## Contents

- [1. Publishing a release](#1-publishing-a-release)
- [2. What to set up on GitHub](#2-what-to-set-up-on-github)
- [3. What is in the package and how it takes effect](#3-what-is-in-the-package-and-how-it-takes-effect)
- [4. Security](#4-security)
- [5. Rollback](#5-rollback)
- [6. Troubleshooting](#6-troubleshooting)
- [7. When CI and CD run](#7-when-ci-and-cd-run)

## 1. Publishing a release

1. Run `pnpm lines:update` to refresh the built-in list of download routes (if it cannot be fetched, keep the one in the repository). Update the version in `package.json` and `CHANGELOG.md`, merge to `main` and wait for CI to pass.
2. Create a tag (`vX.Y.Z`) on GitHub and **publish a Release**. Pushing a tag without publishing a Release does nothing.
   The title is the version number only (`X.Y.Z`) and the body lists the changes; see [Release notes](#release-notes).
3. The workflow builds and uploads. After verifying the package, the bot on the server sends global super admins a 「发现新版本」 (new version found) card.
4. By default it replaces itself and restarts after 10 minutes. You can also press 「立即应用」 (apply now) or 「取消」 (cancel) on the card.

### Release notes

Every Release must describe its changes. Do not leave the body empty or write only "see the changelog".

- Copy this version's section from `CHANGELOG.md` (Chinese), without the version heading. Keep the 「新增」 (added), 「变更」 (changed) and 「修复」 (fixed) groups.
- If upgrading needs a backup, a configuration change or a manual step, put that first.
- After publishing, open the Release page and check that the body is complete. If something is missing, edit the body; this does not deploy again.

### Starting by hand

You can also start it by hand: Actions → `CD · SSH 发布` → Run workflow.

| Input | Purpose |
|---|---|
| `ref` | Tag or commit to deploy, for publishing again or rolling back |
| `dry_run` | Only tests the connection: writes a small file, deletes it and uploads no package |
| `full_gate` | Runs every check again instead of reusing the CI result |

## 2. What to set up on GitHub

In the repository, under Settings → Secrets and variables → Actions:

| Name | Type | Required | Description |
|---|---|---|---|
| `SSH_HOST` | Secret | ✅ | Server domain or IP |
| `SSH_USER` | Secret | ✅ | Account used only for uploads |
| `SSH_PRIVATE_KEY` | Secret | ✅ | Private key used only for releases, pasted completely with its first and last lines |
| `SSH_KNOWN_HOSTS` | Secret | ✅ | The server's host key in `known_hosts` format: `<host> ssh-ed25519 …` |
| `SSH_PORT` | Variable | | Default `22`. If it is not 22, write the host in the host key as `[<host>]:<port>` |
| `SSH_UPLOAD` | Variable | | Set to `off` to stop uploading over SSH when a Release is published |

Put the four secrets in the Environment named `production` (Settings → Environments), so that only the deployment job can read them. To approve each release by hand, add reviewers on the same page.

### The upload account on the server

Create a separate account. Do not use root or the account that runs the bot. It can only use SFTP and only sees the delivery directory:

```text
/srv/qq-deploy/            owned by root, mode 755 (required by chroot)
/srv/qq-deploy/incoming/   writable by the upload account; group is the user running the bot, mode 2770
<program directory>/incoming   symbolic link to the directory above
```

Add a file under `/etc/ssh/sshd_config.d/` with your account name. Reload only after `sshd -t` passes:

```text
Match User <upload account>
    ChrootDirectory /srv/qq-deploy
    ForceCommand internal-sftp -u 0007
    AuthenticationMethods publickey
    AuthorizedKeysFile /etc/ssh/authorized_keys.d/%u
    DisableForwarding yes
    PermitTTY no
Match all
```

Read the host key directly from `/etc/ssh/ssh_host_ed25519_key.pub` on the server. Do not rely only on `ssh-keyscan`.
Afterwards run the workflow by hand with `dry_run` to confirm that it can connect.

### Let the bot download it

Every time a Release is published, the workflow attaches the package `deploy-<version>.tgz` to it. With the hot setting `pullReleases` on, the bot looks at the latest Release every 10 minutes:

- If it is newer than the running version, the bot downloads it to `incoming/`. Verification, the notice and the wait are the same as for an SSH upload.
- The download uses the route chosen by `downloadMirror`. The version, size and SHA-256 come only from GitHub's own API, and a file from a mirror that does not match is not used.
- Each package is handled once. It does not come back after you cancel or roll back, unless you run the release workflow again.
- After 3 failed downloads in a row the global super admins are told. The bot keeps trying every 10 minutes.

If you run unmodified code and never set up SSH uploads, there is nothing to configure on GitHub: the first two steps below are enough. This does not apply to Docker installations, see [Upgrade](./OPERATIONS.md#upgrade).

To switch from SSH uploads:

1. Make sure that the server can reach `https://api.github.com/`.
2. Send the bot `/config set pullReleases on` privately.
3. Once a release has gone through, add `SSH_UPLOAD` with the value `off` under Settings → Secrets and variables → Actions → Variables.

With `off`, publishing a Release no longer uploads over SSH. Running the workflow by hand still does, which helps when the server cannot reach GitHub. Having both on does not update twice.

> **Note**: the bot only downloads from this project's repository. If you run modified code, leave `pullReleases` off, or this project's next version will overwrite it.

## 3. What is in the package and how it takes effect

Each run uploads exactly two files (ADR-0065):

1. `incoming/deploy-<version>.tgz`, the package.
2. `incoming/deploy-<version>.json`, the delivery marker with version, commit, sha256 and build fingerprint. It is **uploaded last**; its presence means the package is complete.

The package contains:

```text
dist/               the compiled backend, with its build identity in dist/build-info.json
web/dist/           the console's pages, served by the admin API
scripts/            class index, restart helper and other scripts
pnpm-lock.yaml      locked dependency versions
.env.example        settings template
CHANGELOG.md        changelog; the new-version notice takes its list of changes from here
```

Source code, other docs, tests and source maps are not uploaded, and `.env`, `data/` and `logs/` on the server are never touched.

When the bot finds the marker:

1. It checks the sha256 and then the fingerprint of the unpacked build. If either is wrong it refuses the package and tells the global super admins. The running service is not affected.
2. It sends the 「发现新版本」 card, which lists the changes since the running version, and waits for `deployRestartDelayMinutes` (10 minutes by default).
3. It replaces `dist/`, `web/dist/` and `scripts/` as whole directories and restarts.
4. It stores the package in `data/packages/` and keeps the last 3 for rollback.

With `autoRestartOnDeploy` off you are still told, but nothing is applied automatically.

> **Note**: if dependencies changed, there is one more step. The package does not contain `node_modules` and does not update `package.json` on the server. When production dependencies are added, removed or upgraded, first update `package.json` and `pnpm-lock.yaml` on the server by hand, then run `pnpm install --prod`.

Two things must stay true when you change the workflow:

- The marker must arrive last, and both files must be uploaded as `*.part` and then renamed. Otherwise the bot sees an incomplete package.
- `.map` files must be deleted before the fingerprint is calculated, or it will never match.

## 4. Security

### Already in place

`test/workflows.test.ts` checks the most important of these:

- Workflows only have `contents: read`. CD also has `actions: read` to look up the CI result. Only the job that attaches the package to the Release can write repository contents.
- Checkout does not keep credentials. SSH credentials come only from Secrets, and a wrong host key stops the connection.
- Checks must pass before deployment.
- Deployments of the same ref run one after another.
- Only files on an allowlist are uploaded.
- Every Action is pinned to a version tag. `@main` and `pull_request_target` are not used.

### Recommended on your side

1. Give the upload account SFTP only, with write access only to `incoming/` (see section 2).
2. Add reviewers to the `production` environment.
3. Protect `v*` tags so that only maintainers can push them.
4. Change the release key regularly, and immediately when people leave.
5. For stricter supply chain control, pin Actions to commit SHAs.

### Reviewing Dependabot pull requests

| Kind | What to do |
|---|---|
| Development dependencies | Merge when CI passes; for major versions read the release notes first |
| `@types/node` | The major version must match the Node.js runtime (currently 24); major updates are ignored in the configuration |
| Production dependencies (`pg`, `fastify`) | Read the release notes first, and try them in a real environment after merging |
| Actions used by CI | Merge when CI passes |
| Actions used only by CD | CI does not cover them; run CD by hand once after merging |

## 5. Rollback

**Preferred: let the bot roll back.** Send `/status proc` privately and press 「回滚上一版本」 (roll back), or press 「回滚到 vX」 on the console's 「运行状态」 (Status) page. It applies the previous package in `data/packages/` again.

**Alternative: deploy an old version.** Run the workflow by hand with the old tag as `ref`. You are told first and the wait applies as usual; press 「立即应用」 if it is urgent.

Both replace only the program and never revert the database. If the upgrade changed data, restore a backup, see [Backup and restore](./OPERATIONS.md#backup-and-restore-sqlite). If the bot no longer starts, see [Manual recovery of package deployments](./OPERATIONS.md#manual-recovery-of-package-deployments).

## 6. Troubleshooting

| Symptom | Check first |
|---|---|
| Published, but the workflow did not run | Whether a Release was really published; drafts and tags alone do not count |
| `缺少配置：…` (missing configuration) | Whether all four secrets are in the `production` environment |
| `Connection timed out` | Whether the firewall and cloud security group allow the SSH port; GitHub's outgoing IPs change |
| `Host key verification failed` | The server was reinstalled or its host key changed: verify the new key, then update `SSH_KNOWN_HOSTS` |
| `Permission denied (publickey)` | Whether the private key is complete with its first and last lines, and the public key is installed for the upload account |
| `Permission denied` after the transfer | Whether the upload account can write to `incoming/` |
| Uploaded, but no 「发现新版本」 card | Whether the bot is running; whether both files are in `incoming/`; whether there are `*.failed-*` files |
| `pullReleases` is on, but no 「发现新版本」 card | Whether `deploy-<version>.tgz` is attached to the Release; `release-puller` in the log |
| The new version does not start | Whether dependencies changed (see section 3); whether `.env` is complete; the output of `node dist/main.js --check` |
| New version number, old behavior | Compare the build fingerprints as in [Confirm that an update took effect](./OPERATIONS.md#confirm-that-an-update-took-effect) |

## 7. When CI and CD run

| What changed | What runs |
|---|---|
| Code, tests, `web/`, workflows, dependencies, `.env.example` and so on | Full CI: type check, all tests, build, and the three console checks |
| Only `docs/**` and `*.md` | Only the documentation checks: privacy scan and workflow checks |
| Both | Both |
| Several pushes to one branch | Only the last run is kept |
| Publishing a Release or running CD by hand | Reuses the CI result if the same commit passed, and only builds again; otherwise runs every check |
| Pushing only a tag | Nothing |
| Every week | Dependency security audit and Dependabot |

The reasons are in ADR-0067. Keep in mind:

- Run `pnpm typecheck` and `pnpm test` locally before merging, and `pnpm web:typecheck`, `web:test` and `web:build` if you changed the console.
- If branch protection makes CI a required check, pull requests with only docs wait for it forever. Make the documentation checks required as well.
- To run the documentation checks locally:

  ```bash
  node node_modules/vitest/vitest.mjs run --configLoader runner test/privacyGuard.test.ts test/workflows.test.ts
  ```
