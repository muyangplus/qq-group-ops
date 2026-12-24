# Contributing

[中文](CONTRIBUTING.md) | English

Thank you for contributing to QQ Group Ops. This guide covers setting up, the checks to run before you submit, and the conventions for code, docs and commits.
Code structure and how to add commands and modules are described in the [development guide](docs/DEVELOPMENT.md) (Chinese).

## Contents

- [Ways to contribute](#ways-to-contribute)
- [Your first code contribution](#your-first-code-contribution)
- [Set up](#set-up)
- [Checks before you submit](#checks-before-you-submit)
- [Code conventions](#code-conventions)
- [Documentation conventions](#documentation-conventions)
- [Writing: leave out self-evident statements](#writing-leave-out-self-evident-statements)
- [Branches and commits](#branches-and-commits)
- [Pull requests](#pull-requests)
- [Security](#security)
- [License](#license)

## Ways to contribute

You can help without writing code:

| What you want to do | How |
|---|---|
| Report a problem | Open an issue as described in [Reporting a bug](docs/en/BUG-REPORT.md) |
| Suggest a feature | Open an issue, choose 「功能建议」 (feature request) and describe the situation where you need it |
| Improve the docs, fix a typo or translate | Open a pull request directly; see [Documentation conventions](#documentation-conventions) |
| Verify features in a real group | Follow the [acceptance checklist](docs/ACCEPTANCE.md) (Chinese) and post the results in an issue |
| Fix a bug or build a feature | See [Your first code contribution](#your-first-code-contribution) |

Small fixes can go straight to a pull request. For larger changes, such as new features, database changes or changes to existing behavior, open an issue and agree on the approach first so your work is not wasted.
The project uses only the official QQ open platform API. Features that depend on personal-account protocol clients will not be merged; see [What we will not do](README.en.md#what-we-will-not-do).

## Your first code contribution

1. Fork this repository on GitHub and clone your fork.
2. Install the dependencies as described in [Set up](#set-up), then run `pnpm test` to confirm it passes before your change.
3. Create a branch from the latest `main`: `git switch -c fix/<name>`.
4. Change the code and add tests. For a bug, first write a test that reproduces it.
5. Run the [checks before you submit](#checks-before-you-submit) and commit in the format described in [Branches and commits](#branches-and-commits).
6. Push to your fork, open a pull request against `main` in this repository and fill in the template.

You can develop without a QQ bot account: the tests do not connect to QQ, and most changes can be verified with tests alone.

## Set up

You need Git, pnpm and Node.js 24 or later, because the program uses the built-in `node:sqlite`. Docker is only needed to try PostgreSQL.

The commands to get the code and install pnpm and the dependencies are in [Installation](README.en.md#installation). You do not need to fill in `.env` just to run the tests.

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

- Do one thing per pull request. Leave unrelated code alone.
- Describe the background, the approach and how you verified it. Link the issue if there is one.
- Attach screenshots if you changed the interface or a card.
- You can open a draft before you finish. After a review, keep committing to the same branch instead of opening a new pull request.
- Type checks, tests and the build must pass.
- Do not submit secrets, real group numbers, personal data or chat messages.

## Security

If you find a vulnerability, follow [Reporting a vulnerability](SECURITY.en.md). Do not open a public issue.

## License

By contributing you agree to release your work under [Apache-2.0](LICENSE).
