# Admin console guide

[中文](../ADMIN-BACKEND.md) | English

Which console page matches each bot feature, the permission it needs, and which features are deliberately left out of the console.
Endpoints are in [Admin API](../ADMIN-API.md) (Chinese), setup and sign-in in [Admin console](./OPERATIONS.md#admin-console), commands in the [command reference](./COMMANDS.md), and the meaning of each rule in [Group rules](./GROUP-RULES.md).

The console is in Chinese only. This guide quotes page names as they appear.

## Contents

- [Conventions](#conventions)
- [Pages](#pages)
- [Features](#features)
- [Not in the console](#not-in-the-console)
- [Appearance](#appearance)

## Conventions

- Changes made in the console use the same services as commands, so permission checks, notification texts and audit records are the same.
- Actions with a large effect, such as kicking, blacklisting and granting roles, ask for confirmation and are audited.
- Lists show the bound QQ or group number, or the short code if nothing is bound. Complete official IDs are only under 「详情」 (Details), except on the 「身份」 (Identities) page, which exists to show them.
- Pages hide or disable what you may not use, but the real limit is on the server. Calling the API directly is refused as well and leaves an audit record.

Permissions are written as numbers: `240` global super admin, `140` group super admin, `130` group admin, `120` moderator.
`/admin login` issues sign-in links to all four roles. The last three only see and handle their own groups.
To keep people from the groups out, turn off 「群管理员登录后台」 on the 「配置」 page.

## Pages

| Page | Address | Purpose |
|---|---|---|
| 工作台 (Dashboard) | `/` | Everything waiting for you |
| 入群审批 (Join approval) | `/pending` | Approve or reject requests, sync with QQ |
| 成员查询 (People) | `/people` | One person's requests, punishments, appeals, blacklist entries and related actions; handle or blacklist on the spot |
| 申诉 (Appeals) | `/appeals` | Review appeals |
| 举报与意见 (Reports) | `/feedback` | Read reports and feedback, mark them handled, turn the box on or off |
| 处罚 (Punishments) | `/punishments` | Records; release, mute, kick, blacklist |
| 黑名单 (Blacklist) | `/blacklist` | Group and global blacklists |
| 群规则 (Group rules) | `/rules` | Global rules, group overrides, keywords, overview of overrides |
| 别名 (Aliases) | `/aliases` | Aliases of classes, colleges and majors |
| 活动 (Events) | `/activities` | Create, copy, edit, choose groups, share by QR code, open, close, cancel, export the list |
| 收集表 (Forms) | `/forms` | Create, edit, post, stop, read, export, delete |
| 定时发言 (Scheduled messages) | `/announcements` | Scheduled messages per group |
| 通知 (Notifications) | `/notify` | Topic levels, test message, subscriptions (read-only) |
| 投递记录 (Deliveries) | `/deliveries` | Who was notified, and why a delivery failed |
| 私信 (Private messages) | `/private` | Turn the private message menu on or off, FAQ |
| 审计 (Audit) | `/audit` | Filter and export records of actions |
| 报表 (Reports) | `/reports` | Group activity, moderation, work per moderator, sign-ups, deliveries |
| 权限 (Permissions) | `/permissions` | Grant and revoke roles |
| 身份 (Identities) | `/identities` | QQ and group numbers matched to official IDs (read-only) |
| 运行状态 (Status) | `/status` | Health, periodic tasks, rollback, unused sign-in links |
| 配置 (Settings) | `/settings` | Hot settings (editable) and core settings from `.env` (read-only) |

The sidebar groups pages by purpose. On a phone, the first group is at the bottom and the rest is under 「更多」 (More):

| Group | Pages |
|---|---|
| 待处理 (To do) | 工作台, 入群审批, 申诉, 举报与意见 |
| 成员 (Members) | 成员查询, 处罚, 黑名单 |
| 群运营 (Group) | 活动, 收集表, 定时发言, 群规则 |
| 记录 (Records) | 报表, 审计, 投递记录 |
| 平台 (Platform, global super admin) | 运行状态, 配置, 通知, 私信, 权限, 身份, 别名 |

- Press <kbd>Ctrl</kbd> <kbd>K</kbd> (<kbd>⌘</kbd> <kbd>K</kbd> on a Mac) or 「搜索页面或成员」, and type what you want to do or a QQ number to go straight there.
- Filters and page numbers are part of the address, so going back, refreshing and bookmarks keep your place.

Dashboard, join approval and reports on a phone, with made-up data. For the desktop pages, see [Screenshots](../images/README.md) (Chinese).

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../images/phone-dashboard-dark.png">
    <img src="../images/phone-dashboard-light.png" alt="Dashboard on a phone" width="32%">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../images/phone-pending-dark.png">
    <img src="../images/phone-pending-light.png" alt="Join approval on a phone" width="32%">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../images/phone-reports-dark.png">
    <img src="../images/phone-reports-light.png" alt="Reports on a phone" width="32%">
  </picture>
</p>

## Features

| Feature | Command | Permission | Console |
|---|---|---|---|
| Pending requests | `/pending` | 120 | ✅ With a summary of the applicant's profile, student ID masked |
| Approve, reject | `/approve`, `/reject` | 130 | ✅ With your own reason |
| Sync with QQ | `/sync` | 120 | ✅ |
| View, edit group rules | `/rules`, `/rules set` | 120 / 130 | ✅ Several at once, with the changes listed before saving |
| Global rules, overview of overrides | `/rules all`, `/rules overrides` | 240 | ✅ |
| Keywords, restoring inheritance | `/rules add`, `/rules del` and the rules card | 130 | ✅ Keywords can be pasted in bulk |
| Rules by time of day | Commands can only clear: `/rules set schedules clear` | 130 | ✅ |
| Trying a rule | None | 120 | ✅ |
| Rule history, undoing a change | None | 130 | ✅ |
| Join roster: import, change expiry, delete | None | 130 | ✅ Only the number of people is shown after import |
| Aliases | `/alias` | 240 | ✅ |
| FAQ | `/faq` (read only) | 240 | ✅ Edited only in the console |
| Private message menu | None | 240 | ✅ Turned on and off only in the console |
| Punishments and actions | `/punish` | 120 | ✅ Global blacklisting needs 240 |
| Blacklist | `/blacklist` | 120 / 240 | ✅ The global part needs 240; entries can expire after some days |
| Reviewing appeals | Appeal card | 120 | ✅ Shows the time left |
| Managing events | `/activity` | 130 | ✅ The statistics image is only in the bot; the console has reports |
| Scheduled messages | `/announce` | 130 | ✅ |
| Polls | `/vote` | 130 | Not yet, only in the bot |
| Forms | `/form` | 130 | ✅ Reading and exporting answers only in the console |
| Reports and feedback | `/report`, `/feedback` | 120, switch 130 | ✅ Moderators cannot see who sent them |
| Notification levels, test message | `/notify level`, `/notify test` | 240 / yourself | ✅ |
| Notification subscriptions | `/notify` | Yourself | Read-only: you can see who subscribed to what, not subscribe for others |
| Granting, revoking roles | `/perm` | 240 | ✅ Group roles can expire; you cannot revoke your own global super admin role |
| Binding identities | `/bind` | Yourself / 130 / 240 | Read-only |
| Audit and export | `/audit`, `/export audit` | 120 / 130 | ✅ A full export needs 240 |
| Status and self-check | `/status`, `/status proc` | 120 / 240 | ✅ Features that failed to load can be retried |
| Rollback | `/status proc` card | 240 | ✅ Shown only when there is a version to return to |
| Restart, cancelling or applying an update now | `/restart`, update card | 240 | Read-only: shows the waiting version and planned time |
| Hot settings | `/config` | 240 | ✅ |
| Sign-in link | `/admin login` | 120 | Only from the bot, privately; viewing and revoking unused links needs 240 |
| Reports | None | 130 / 240 | ✅ Only in the console |
| Delivery records | None | 120 | ✅ Only in the console |

## Not in the console

| Feature | Why |
|---|---|
| `/data` (export, delete, anonymize personal data) | Personal data across the platform is not handled in a browser, to avoid mistakes. The console only shows in the audit what was done |
| Editing `/profile`, submitting appeals | These belong to the users themselves |
| `/migrate` | Done once and cannot be undone; you need to read the preview first |
| `/restart`, `/stop`, `/start` | They take the bot offline or silence it, so they stay in private messages |
| Binding identities for others (`/bind user`, `/bind groupid`) | High risk; the console only has the read-only 「身份」 page |
| Changing secrets, ports, the database | Only by editing `.env` on the server; the console shows whether they are set |
| `/help`, `/menu`, the `/test` commands | Made for the chat window |

The reasons are in ADR-0056, ADR-0058 and ADR-0060 of [Decisions](../DECISIONS.md) (Chinese).

## Appearance

There are two looks, 「浅蓝卡片」 (light blue cards, default) and 「黑白双栏」 (black and white, two columns), each with a light and a dark theme. Colors can be 「素色」 (calm, default) or 「鲜艳」 (vivid). The choice is stored in your browser.
Both looks have the same features and permissions. The design choices are in ADR-0078.

The dashboard in the black and white look, with made-up data:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../images/dashboard-mono-dark.png">
  <img src="../images/dashboard-mono-light.png" alt="Dashboard in the black and white look: appeals and join requests on the left, events and activity on the right">
</picture>
