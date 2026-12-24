# Reporting a bug

[中文](../BUG-REPORT.md) | English

Read this when the bot or the admin console misbehaves and you want to report it: what to check first, what to include, how to get the logs and how to remove private data from them.
Security vulnerabilities do not belong here; see [Reporting a vulnerability](../../SECURITY.en.md).

## Contents

- [Where to report](#where-to-report)
- [Check first](#check-first)
- [What to include](#what-to-include)
- [Getting the version and logs](#getting-the-version-and-logs)
- [Remove private data and secrets](#remove-private-data-and-secrets)
- [Example](#example)
- [After you submit](#after-you-submit)

## Where to report

| Situation | Where to go |
|---|---|
| The program does not do what the docs say, shows an error or crashes | Open a GitHub issue and choose 「Bug 报告」 (bug report) |
| You want a feature, or something is inconvenient | Open a GitHub issue and choose 「功能建议」 (feature request) |
| You found a security vulnerability | [Reporting a vulnerability](../../SECURITY.en.md); do not open a public issue |
| Something about your own group, such as a wrong punishment or an opinion on its rules | Send the bot `/appeal` or `/feedback` in a private message; the group's moderators handle it. `/feedback` works only if the group turned it on |

If the bot is flooding a group or punishing people by mistake, [make it stop](./OPERATIONS.md#emergency-make-the-bot-stop) before you report.

## Check first

1. Go through [Troubleshooting](./OPERATIONS.md#troubleshooting). Many symptoms come from settings or QQ permissions.
2. Look at the [TODO and known limits](../../TODO.md) (Chinese) to make sure it is not a known limit.
3. Look at the [changelog](../../CHANGELOG.md) (Chinese) to see whether a newer version fixed it. If you can upgrade, upgrade and try again.
4. Search the issues, including closed ones. If the problem is already there, add your details to it.

## What to include

Report one problem per issue. These are required:

| Item | How to write it |
|---|---|
| What happened | What you saw, with the exact error text; not just "it does not work" |
| What should have happened | One sentence, ideally with the section of the docs that says so |
| Steps to reproduce | Step by step from the start: commands sent, buttons pressed, in a group or in a private message |
| Version | See [Getting the version and logs](#getting-the-version-and-logs) |
| Deployment and database | systemd, Docker Compose or local development; SQLite, PostgreSQL or `memory` |

Add these if you have them; they save questions later:

- How often it happens: every time or sometimes. If sometimes, give the approximate time.
- When it started: right after an upgrade, a settings change or a rule change?
- The role of the person involved: global super admin, group super admin, group admin, moderator or member.
- The error code returned by QQ, shown as `err_code` in the log.
- If the bot does not respond in a group: whether 「接收所有消息」 (receive all messages) is on, and whether the bot is a QQ group administrator.
- For the admin console: browser and version, computer or phone, and a screenshot.

You can report a problem you cannot reproduce reliably. Say what you tried.

## Getting the version and logs

### Version

- The bot replies: send `/status` in a private message; the card shows the version.
- You can open the console: look at the 「运行状态」 (Status) page.
- Neither works: read `version` in `package.json` in the program directory. If you run from source, also include the output of `git rev-parse --short HEAD`.

### Logs

By default the log is `logs/qq-group-ops.log` in the program directory, one entry per line. Use the command that matches your deployment:

```bash
tail -n 200 logs/qq-group-ops.log             # default log file
journalctl -u qqops --since "10 minutes ago"  # running under systemd
docker compose logs --since 10m bot           # running with Docker Compose
```

- Repeat the action, then take the log. Paste only the few dozen lines around the problem, not the whole file.
- If that is not enough, set `LOG_LEVEL` to `debug` in `.env`, restart and reproduce it again. Set it back to `info` afterwards.

## Remove private data and secrets

> **Note**: Issues are public, and people may have seen the content before you edit or delete it. Clean it up before you submit.

Logs, screenshots and databases may contain the following. Replace it first:

| Content | Replace with |
|---|---|
| QQ numbers | `10001`; use `10001` and `10002` to tell people apart |
| Group numbers | `654321` |
| Official IDs (long strings of letters and digits) | `user A`, `group A` |
| Names, student numbers, nicknames, avatars, chat messages | Remove or blur |
| Server addresses, domains | `ops.example.com` |
| Client Secret, tokens, database passwords, console sign-in links | Delete completely |

Do not upload `.env`, database files or backups. If you already posted a secret, reset it on the QQ open platform right away. Deleting the issue is not enough.

## Example

```text
Title: [Bug] Rejecting a request shows the default reason instead of mine

What happened: I entered a reason in the console and pressed 「拒绝」 (reject). The applicant still saw the default reason.
What should have happened: the applicant sees the reason I entered.

Steps to reproduce:
1. Sign in to the console as a group admin and open 「入群审批」 (join requests)
2. Pick a request and enter "please state your class" as the reason
3. Press 「拒绝」 and check the result with the applicant's account

How often: every time
Version: 1.2.3
Deployment: systemd; database: SQLite
Log: (a few dozen lines around the problem, numbers replaced)
```

Write a title that says what goes wrong and when, not just "error" or "help".

## After you submit

- The maintainer may ask for details or ask you to try a newer version, so watch your GitHub notifications.
- If you find the cause yourself, write it down before closing the issue. It helps the next person.
- If you want to fix it yourself, say so in the issue, then open a pull request as described in [Contributing](../../CONTRIBUTING.en.md).
