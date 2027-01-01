<img src="docs/images/icon.png" alt="QQ Group Ops icon" width="96">

# QQ Group Ops

[中文](README.md) | English | [Project page (Chinese)](https://www.muyangplus.top/projects/qq-group-ops/)

[![CI status](https://github.com/muyangplus/qq-group-ops/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/muyangplus/qq-group-ops/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/muyangplus/qq-group-ops?label=release)](https://github.com/muyangplus/qq-group-ops/releases/latest)
[![License](https://img.shields.io/github/license/muyangplus/qq-group-ops?label=license)](LICENSE)
[![Node.js 24+](https://img.shields.io/badge/Node.js-24%2B-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Official QQ API](https://img.shields.io/badge/QQ-official%20API-12B7F5)](https://bot.q.qq.com/wiki/develop/api-v2/)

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
| Operations | Self-check, automatic updates, rollback on failure, daily backups, temporary silence, data migration, personal data export and anonymization |

In a group, the bot **only responds to commands from moderators and above**. Ordinary members should message the bot privately. Keyword checks still apply to every member.

Many features have not yet been verified one by one in a real group. Progress and known limits are in [TODO](TODO.md) (Chinese).

## Screenshots

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/dashboard-dark.png">
  <img src="docs/images/dashboard-light.png" alt="Console dashboard with join requests, appeals and open events">
</picture>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/pending-dark.png">
    <img src="docs/images/pending-light.png" alt="Join approval page with the answer and profile of each applicant" width="49%">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/rule-try-dark.png">
    <img src="docs/images/rule-try-light.png" alt="Trying a rule: what would happen to a message, and why" width="49%">
  </picture>
</p>

All data shown is made up. More pages, and how they look on a phone, are in [Screenshots](docs/images/README.md) (Chinese).

## Installation

### Requirements

- A bot created on the [QQ Open Platform](https://q.qq.com/). You need its AppID and Client Secret.
- From source: Git, Node.js 24 or later, and pnpm.
- With Docker: Git, Docker and Docker Compose.

SQLite is the default, so there is no database to install. Messages arrive over a long-lived connection by default, so no public address is needed.

### 1. Get the code

```bash
git clone https://github.com/muyangplus/qq-group-ops.git
cd qq-group-ops
cp .env.example .env
```

### 2. Fill in the settings

Edit `.env`. Start with these two and leave the rest at their defaults:

```bash
QQ_BOT_APP_ID=your-app-id
QQ_BOT_CLIENT_SECRET=your-client-secret
```

### 3. Start the bot

Choose one of the two ways.

**From source**:

```bash
npm install -g pnpm@11
pnpm install
pnpm build
pnpm start
```

If the default npm registry is unreachable, add `--registry=https://registry.npmmirror.com` to both install commands.

**With Docker**:

```bash
docker compose up -d --build bot
docker compose logs -f bot
```

The bot is connected to QQ when the log shows `gateway ready: bot authenticated`.

### 4. First-time setup

1. Get your own official ID as described in [Initial global super admin](docs/en/CONFIGURATION.md#initial-global-super-admin), put it in `ADMIN_USER_IDS` in `.env`, and restart. With Docker, run `docker compose up -d bot` for changes in `.env` to take effect.
2. Message the bot privately with `/myperm` to confirm you are the global super admin, then send `/bind qq <your QQ number>` to bind your QQ number.
3. Add the bot to a group. In the group, mention the bot and send `/bind group <group number>` to bind it, then `/rules` to set up its rules.
4. Ask a QQ group administrator to turn on 「接收所有消息」 (receive all messages) on the bot's profile page. Without it the bot only receives messages that mention it, and keyword checks do not work.

For long-term running, the web console, backup and upgrades, see [Operations and deployment](docs/en/OPERATIONS.md).

## Documentation

| What you want to do | Read |
|---|---|
| Look up commands and roles | [Command reference](docs/en/COMMANDS.md) |
| Set up join approval, moderation and welcome messages | [Group rules](docs/en/GROUP-RULES.md) |
| Use the web console | [Admin console guide](docs/en/ADMIN-BACKEND.md) |
| Change settings | [Configuration](docs/en/CONFIGURATION.md) |
| Run long term, upgrade, back up, troubleshoot | [Operations and deployment](docs/en/OPERATIONS.md) |
| Understand the code structure and technology choices | [Architecture](docs/ARCHITECTURE.md) (Chinese) |
| See what changed in each version | [Changelog](CHANGELOG.md) (Chinese) |

The rest is in the [documentation index](docs/en/README.md). The Chinese documents are the primary version; if the two differ, follow the Chinese one.

## Contributing

- Submit code or documentation: [Contributing](CONTRIBUTING.en.md)
- Report a problem: [Reporting a bug](docs/en/BUG-REPORT.md)
- Report a security problem: [Reporting a vulnerability](SECURITY.en.md); do not open a public issue

## What we will not do

- Use personal-account protocol clients.
- Keep chat messages long term by default.
- Promise features that depend on official abilities we have not confirmed.

## License

[Apache-2.0](LICENSE)

If this project helps you, a star is welcome.
