# Documentation index

[中文](../README.md) | English

English versions cover using, configuring and running the bot. The Chinese documents are the primary version; if the two differ, follow the Chinese one.

The bot and the admin console are in Chinese only. These documents quote names from the interface as 「中文」 with an English explanation.

## Available in English

| Document | What it covers |
|---|---|
| [Project README](../../README.en.md) | What the project does, installation |
| [Command reference](./COMMANDS.md) | Every command, its permissions and behavior |
| [Group rules](./GROUP-RULES.md) | Keywords, penalties, flood and ad control, join review, welcome messages, global rules |
| [Admin console guide](./ADMIN-BACKEND.md) | Console pages and the command each one matches |
| [Operations and deployment](./OPERATIONS.md) | Long-term running, reverse proxy, backup, silence, troubleshooting |
| [Configuration](./CONFIGURATION.md) | `.env`, `/config`, database tables |
| [Automatic releases](./CD.md) | How a GitHub Release updates your server, and how to roll back |
| [Contributing](../../CONTRIBUTING.en.md) | Ways to contribute, setup, checks, branches and commits |
| [Reporting a bug](./BUG-REPORT.md) | Where to report, what to include, getting logs and removing private data |
| [Reporting a vulnerability](../../SECURITY.en.md) | How to report a security problem |

## Chinese only

| Document | What it covers |
|---|---|
| [Development guide](../DEVELOPMENT.md) | Everyday commands, adding commands and modules, writing tests |
| [Architecture](../ARCHITECTURE.md) | Technology stack, layers, module boundaries, how a message flows |
| [Admin API](../ADMIN-API.md) | Authentication, permission levels, every endpoint |
| [Card standard](../CARD-STANDARD.md) | Hard limits and design rules for cards and buttons |
| [Decisions](../DECISIONS.md) | Background and outcome of each important choice (ADR) |
| [Style guide](../STYLE.md) | Structure, wording and punctuation of the docs |
| [Acceptance checklist](../ACCEPTANCE.md), [test run handbook](../REAL-MACHINE-RUN.md), [test run checklist](../REAL-MACHINE-CHECKLIST.md) | Verification in a real QQ group |
| [Data compliance](../DATA-COMPLIANCE.md) | What data is stored, for how long, how to delete and export it |
| [Screenshots](../images/README.md) | Main console pages, with made-up data |
| [Security and dependency audits](../SECURITY.md) | Audits, upgrades, secrets |
| [TODO](../../TODO.md), [roadmap](../ROADMAP.md), [changelog](../../CHANGELOG.md) | Open work, plans, every change |

## Terms

| English | In the interface | Meaning |
|---|---|---|
| Global super admin | 全局超管, 全局超级管理员 | Has every permission in every group |
| Group super admin | 本群超管 | Highest role within one group |
| Group admin | 群管理员 | Granted with `/perm`; not the same as a QQ group administrator |
| Moderator | 审核员 | Handles pending requests, punishments and appeals |
| QQ group administrator | QQ 群管理员 | A role inside QQ itself |
| QQ number, group number | QQ号, 群号 | The numbers people see in QQ |
| Official ID | 官方 ID | The long internal ID QQ gives the bot (openid) |
| Short code | 短码 | Six characters such as `#M7K2Q9`, used instead of an official ID |
| Core setting | 核心项 | Set in `.env`; needs a restart |
| Hot setting | 热改项 | Stored in the database; takes effect immediately |
| Card | 卡片 | A formatted message with buttons |
| Admin console | 管理后台 | The web interface |
