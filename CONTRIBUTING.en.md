# Contributing

[中文](CONTRIBUTING.md) | English

Thank you for contributing to QQ Group Ops. This guide covers setting up, the checks to run before you submit, and the conventions for code, docs and commits.
Code structure and how to add commands and modules are described in the [development guide](docs/DEVELOPMENT.md) (Chinese).

## Contents

- [Set up](#set-up)
- [Checks before you submit](#checks-before-you-submit)
- [Code conventions](#code-conventions)
- [Documentation conventions](#documentation-conventions)
- [Writing: leave out self-evident statements](#writing-leave-out-self-evident-statements)
- [Branches and commits](#branches-and-commits)
- [Pull requests](#pull-requests)
- [Security](#security)
- [License](#license)

## Set up

You need Git, pnpm and Node.js 24 or later, because the program uses the built-in `node:sqlite`. Docker is only needed to try PostgreSQL.

```bash
corepack enable
pnpm install
```

If the default npm registry is unreachable:

```bash
pnpm install --registry=https://registry.npmmirror.com
```

## Checks before you submit

```bash
pnpm typecheck
pnpm test
pnpm build
```

If you changed the admin console (`web/`), also run:

```bash
pnpm web:install     # first time only; the console has its own dependencies
pnpm web:typecheck
pnpm web:test
pnpm web:build
```

If you only changed documentation, the documentation checks are enough:

```bash
node node_modules/vitest/vitest.mjs run --configLoader runner test/privacyGuard.test.ts test/workflows.test.ts
```

## Code conventions

- Use TypeScript with two-space indentation.
- Prefer pure functions and services that can be tested on their own. Keep business logic out of entry files.
- Keep code that talks to QQ separate from business code. Dependency directions are described in [Architecture](docs/ARCHITECTURE.md) (Chinese).
- Before using a QQ API, check the request and response against the [official documentation](https://bot.q.qq.com/wiki/develop/api-v2/).

## Documentation conventions

The Chinese documents are the primary version and follow the [documentation style guide](docs/STYLE.md) (Chinese). When you change code, update:

| What changed | What to update |
|---|---|
| Behavior users can notice | `Unreleased` in [CHANGELOG.md](CHANGELOG.md) |
| Command usage | [Command reference](docs/COMMANDS.md); group rules go in [Group rules](docs/GROUP-RULES.md) |
| Settings | [Configuration](docs/CONFIGURATION.md); for core settings also `.env.example` |
| An important design choice | Append an ADR to [Decisions](docs/DECISIONS.md) |
| Behavior that must be confirmed in a real group | [Acceptance checklist](docs/ACCEPTANCE.md) |

If the document has an English version, update it in the same pull request. If you cannot write one of the two languages, say so in the pull request.

## Writing: leave out self-evident statements

Do not explain what the reader already knows. This applies to code comments, card text, docs and commit messages.

| Avoid | Why | Instead |
|---|---|---|
| "Only global super admins can use this command" on a card only they can see | Everyone reading it is a global super admin | Describe the feature |
| "This release triggers a deployment" in the changelog | Readers want to know what changed | List the changes; deployment belongs in [Automatic releases](docs/en/CD.md) |
| "Detected three times in a row, so the upload is complete" | Internal reasoning is not what users need | "Ready" |
| A comment that repeats the code, such as `// return true` | It says nothing new | Delete it |

A commit message says what changed and why. It does not say "this commit does not affect X".

## Branches and commits

- The main branch is `main`. All changes go through pull requests.
- Name branches `feat/<name>`, `fix/<name>` or `docs/<name>`.
- Commit messages use Conventional Commits in Chinese. Commit code and documentation separately:
  - `feat(审批): 支持自定义拒绝理由`
  - `fix(规则): 修复空关键词列表报错`
  - `docs(配置): 更新热改项说明`

## Pull requests

- Describe the background, the approach and how you verified it. Link the issue if there is one.
- Type checks, tests and the build must pass.
- Do not submit secrets, real group numbers, personal data or chat messages.

## Security

If you find a vulnerability, follow [Reporting a vulnerability](SECURITY.en.md). Do not open a public issue.

## License

By contributing you agree to release your work under [Apache-2.0](LICENSE).
