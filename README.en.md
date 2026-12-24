# QQ Group Ops

[中文](README.md) | English

[![CI status](https://github.com/muyangplus/qq-group-ops/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/muyangplus/qq-group-ops/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/muyangplus/qq-group-ops?label=release)](https://github.com/muyangplus/qq-group-ops/releases/latest)
[![License](https://img.shields.io/github/license/muyangplus/qq-group-ops?label=license)](LICENSE)
[![Node.js 24+](https://img.shields.io/badge/Node.js-24%2B-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)

> An open-source platform for managing and running QQ groups, built on the official QQ Open Platform API: join approval, moderation, punishments and appeals, event sign-up, polls, forms and scheduled messages, with a web admin console.

It uses only the official QQ Open Platform API. It does not use personal-account protocol clients such as OneBot, NapCat or Lagrange.

The bot's replies and the admin console are in Chinese only. The English docs quote Chinese button names and explain what they mean.

## Features

| Feature | What it does |
|---|---|
| Join approval | Approve or reject from a private-message card, a command or the console. Requests can be handled automatically by class, name, regular expression, college, entry year or roster. Requests missed while the bot was offline are picked up later |
| Moderation | When a keyword or regular expression matches, apply any combination of warn, recall, mute, kick and blacklist. Optional flood control, blocking of links, group numbers and share cards, and heavier penalties for repeat offenders. Global rules with per-group overrides, time-of-day schedules, and a way to try a rule before you change it |
| Punishments and appeals | Every punishment is recorded and can be released or adjusted from a card. The person affected can appeal. Per-group and global blacklists |
| Events | Publish events, one-tap sign-up, waitlist, college and entry-year limits, statistics image, list export |
| Scheduled messages | Group admins send messages to their own group on a cron schedule. Off by default |
| Polls | Started by group admins; members vote with buttons, one vote each, and results are announced at the deadline |
| Forms | Group admins write the questions, members answer in private messages, and the console shows and exports the answers |
| Reports and feedback | Members submit in private messages and moderators handle them. Nobody is punished automatically. Off by default in every group |
| Notifications | Subscribe to private messages by topic: join requests, punishments, events, and daily or weekly summaries |
| FAQ | Answers common questions in private messages by keyword. Content is maintained in the console |
| Admin console | Approve requests, edit rules, read audit records and reports, manage events and change settings in a browser. Two looks, light and dark |
| Operations | Self-check, deployment watching, rollback on failure, temporary silence, data migration, personal data export and anonymization |

In a group, the bot **only responds to commands from moderators and above**. Ordinary members should message the bot privately. Keyword checks still apply to every member.

## Project status

- The core features are all built and deployed. See the [changelog](CHANGELOG.md) (Chinese) for the latest version and every change.
- Many features have not yet been verified one by one in a real group. The list, known limits and plans are in [TODO](TODO.md) (Chinese).
- Some abilities depend on what QQ has enabled for your bot: custom buttons, removing members, the official blacklist. Without them the bot falls back or explains why in the log.
- QQ offers bots no content safety API, so image content is not checked. Links, group numbers and share cards are blocked by local rules. AI-assisted moderation is not implemented.

## Quick start

You need Node.js 24+ and pnpm.

```bash
corepack enable
pnpm install
cp .env.example .env     # fill in QQ_BOT_APP_ID, QQ_BOT_CLIENT_SECRET, ADMIN_USER_IDS
pnpm build && pnpm start # use pnpm dev for local development
```

SQLite is the default, so there is no database to install. After starting the bot, do three things:

1. Message the bot privately with `/bind qq <your QQ number>`, then send `/myperm` to confirm you are the global super admin.
2. In the group, send `/bind group <group number>` to bind it, then `/rules` to set up its rules.
3. Appoint group admins with `/perm grant admin <group number> <QQ number>`.

To let the bot see ordinary messages and commands without an `@`, a QQ group administrator has to turn on 「接收所有消息」 (receive all messages) on the bot's profile page.

Docker, webhook mode, reverse proxy, the admin console, backup and upgrades are covered in [Operations and deployment](docs/en/OPERATIONS.md).

## Configuration

- **Core settings** live in `.env`: secrets, database, listening ports, logging. Restart after changing them.
- **Hot settings** live in the database: retention periods, scan intervals, the scheduled message switch and so on. Change them with `/config` in a private message or on the console's 「配置」 (Settings) page. They take effect immediately.

Do not write trailing comments in `.env`: with `KEY=value # note`, the note becomes part of the value. Do not put real values in `.env.example`. Every setting is described in [Configuration](docs/en/CONFIGURATION.md).

## Permissions

| Role | Scope | Can do |
|---|---|---|
| Global super admin (全局超管) | Everything | All features, including granting roles, global rules, platform settings and every group in the console |
| Group super admin (本群超管) | One group | Every management feature in that group, nothing across groups |
| Group admin (群管理员) | One group | Approve requests, edit rules, run events, schedule messages, export |
| Moderator (审核员) | One group | View pending requests and audit records, handle punishments and appeals, manage the group blacklist |

All four roles can sign in to the admin console. The last three only see their own groups.
Roles are always granted by hand with `/perm`. Owning a QQ group does not give anyone a role. See [Roles and permissions](docs/en/COMMANDS.md#roles-and-permissions).

## Tech stack

| Part | Choice |
|---|---|
| Runtime | Node.js 24+ (built-in `node:sqlite`), TypeScript, pnpm |
| Server | Fastify; native `fetch` and WebSocket for the QQ API |
| Database | SQLite (default) or PostgreSQL 16 (optional) |
| Admin console | Vite + Vue 3 + TypeScript + Tailwind CSS 3 (`web/`, with its own dependencies) |
| Tests | Vitest |
| Deployment | Packaged by GitHub Actions, or Docker Compose |

## Documentation

English versions are available for the documents most people need. The Chinese documents are the primary version; if the two differ, follow the Chinese one. The full list is in the [documentation index](docs/en/README.md).

- [Command reference](docs/en/COMMANDS.md): every command, its permissions and behavior
- [Group rules](docs/en/GROUP-RULES.md): join approval, moderation and welcome settings
- [Admin console guide](docs/en/ADMIN-BACKEND.md): which page does what
- [Operations and deployment](docs/en/OPERATIONS.md): install, start, upgrade, back up, troubleshoot
- [Configuration](docs/en/CONFIGURATION.md): `.env`, `/config`, database tables
- [Automatic releases](docs/en/CD.md): how a GitHub Release reaches your server
- [Contributing](CONTRIBUTING.en.md), [reporting a bug](docs/en/BUG-REPORT.md) and [reporting a vulnerability](SECURITY.en.md)

## What we will not do

- Use personal-account protocol clients.
- Keep chat messages long term by default.
- Promise features that depend on official abilities we have not confirmed.

## License

[Apache-2.0](LICENSE)
