# Group rules

[中文](../GROUP-RULES.md) | English

Group rules decide what the bot does in a group: which messages it checks, how it handles violations, how it reviews join requests, and what it says to new members.
This document explains how to set each rule and how the bot applies it. Other commands are in the [command reference](./COMMANDS.md); how rules are stored is in [Configuration](./CONFIGURATION.md#how-group-rules-are-stored).

Changes take effect immediately and survive restarts. Besides commands and cards, you can use the console's 「群规则」 (Group rules) page. Schedules, trying a rule, change history and roster import exist only in the console.

## Contents

- [View and edit](#view-and-edit)
- [Global rules and inheritance](#global-rules-and-inheritance)
- [Keywords](#keywords)
- [Moderation regular expressions](#moderation-regular-expressions)
- [User allowlist](#user-allowlist)
- [Flooding, ads and repeat offenders](#flooding-ads-and-repeat-offenders)
- [Handling violations](#handling-violations)
- [Join review](#join-review)
- [Class index](#class-index)
- [College and entry-year lists](#college-and-entry-year-lists)
- [Welcoming new members](#welcoming-new-members)
- [Main switch and other settings](#main-switch-and-other-settings)
- [Example](#example)
- [Field reference](#field-reference)
- [Common problems](#common-problems)

## View and edit

| Action | Command | Lowest role |
|---|---|---|
| View this group's rules | `/rules` | Moderator |
| Change this group's rules | `/rules set <field> <value>` | Group admin |
| Add or remove one keyword, exception, regular expression or allowlist entry | `/rules add <list> <item>`, `/rules del <list> <item>` | Group admin |
| View global rules | `/rules all` | Global super admin |
| Change global rules | `/rules set all <field> <value>` | Global super admin |
| See which groups changed which fields | `/rules overrides [+page]` | Global super admin |

First bind your QQ number, and bind the group number in the group. See [Binding QQ and group numbers](./COMMANDS.md#binding-qq-and-group-numbers).

In a private message, put the group number first. `#group short code` works too:

```text
/rules 654321
/rules set 654321 keywords 广告,刷屏
/rules add 654321 keyword 刷屏
```

### The rules card

`/rules` returns an overview card that lists the fields this group has set itself; the rest inherit the global rules. Group admins see these entries:

| Button | What is inside |
|---|---|
| 开关设置 (Switches) | Keyword filter, join review, export |
| 入群审核 (Join review) | The five decision modes; requiring a class, a name, or being on the roster |
| 违规处理 (Violations) | Warn, recall, mute, kick, blacklist, plus mute duration, regular expressions and the allowlist |
| 关键词 (Keywords) | Add and remove one by one, 3 per page |
| 名单筛选 (Lists) | Allow and deny lists of colleges and entry years |
| 刷屏广告 (Flood and ads) | Switches for flooding, links, group numbers, cards and repeat offenders |
| 更多设置 (More) | Main switch, auto-approve, notifications, texts, regular expressions, message retention, welcome |

- A switch shows its **current state**, for example 「过滤 开」 (filter on). In private messages pressing it toggles the setting. In a group it only fills in the command; nothing changes until you send it.
- 「恢复本页继承」 clears only this page's own settings. 「恢复全部继承」 clears all of the group's own settings. Both buttons only fill in `/rules reset …`; nothing changes until you send it.

You can also send the commands yourself:

```text
/rules panel keyword                 # open a page, here the keywords
/rules reset keyword                 # clear the group's own settings on this page
/rules reset 全部                     # clear all of the group's own settings
```

The page names are `toggle`, `decision`, `punish`, `keyword`, `regex`, `roster`, `more`, `welcome`, `guard`.

## Global rules and inheritance

There are two layers, global and group. Inheritance works **per field**: if the group has set a field, its value is used; otherwise the global value; otherwise the built-in default.

```text
/rules set all keywords 广告          # global: used by every group without its own keywords
/rules set keywords 本群违禁词         # this group: now only 「本群违禁词」 counts; the global 「广告」 is no longer inherited
```

- Instead of `all` you can write `global`, `default`, `全局` or `默认`.
- The global rules card has the same entries as the group card. There, 「恢复本页继承」 returns to the built-in defaults.
- 「覆盖率总览」 lists the fields each group has set itself. Use it to find out why one group behaves differently.

## Keywords

```text
/rules set keywords 广告,刷屏,加群     # replace the whole list; separate with commas, 、 or spaces
/rules set keywords clear            # empty the list
/rules add keyword 广告               # add one, at most 50 characters
/rules del keyword 广告               # remove one
/rules del keyword #2                # remove by number, so the word does not appear in the group
/rules keyword +2                    # open page 2 of the keyword card
```

- Duplicates and spaces are removed and the list is sorted when saved.
- Matching any keyword runs the actions chosen in [Handling violations](#handling-violations) and writes an audit record.
- **Cards in the group never list the words**, only how many there are. QQ blocks cards that contain banned words, and the whole group should not see the list. Press 「词表」 to have the bot send it to you privately, or use the console.

### When a keyword does not count

| Keyword | How it is matched | Does not count | Counts |
|---|---|---|---|
| Up to 4 letters, such as `vx` | As a whole word | `ad` in `download`, random IDs inside links | `加vx123`, `vxabc123`, `sbsb`, `ads` |
| Up to 6 digits, such as `110` | As a whole number | `21103` | `打110吧`; `666` in `66666` |
| 2–3 Chinese characters, such as `代考` | **Suspected** when both ends fall in the middle of other words | 「近代考古」 | 「有代考吗」 |
| Anything else | Contained anywhere | | |

- A **suspected** match neither warns nor punishes. It only leaves a 「转人工审核」 (needs human review) audit record. If the same message also has a definite match, that one is handled as usual.
- @ mentions and QQ emoji are not matched.
- For broader matching, such as `ad` anywhere, use a [moderation regular expression](#moderation-regular-expressions).

If a normal word is still caught, add it as an **exception**. A keyword inside an exception does not count, but the same keyword elsewhere in the message still does:

```text
/rules add exception 体操             # with the keyword 「操」, let 「体操」 through
/rules del exception 体操
/rules set exceptions 体操,操场       # replace the whole list; clear empties it
```

## Moderation regular expressions

For content keywords cannot describe. A match is handled like a keyword match.

```text
/rules add regex (?:\+?86)?1[3-9]\d{9}   # add one
/rules del regex 2                       # remove by number
/rules set regex 广告、刷屏               # replace the whole list; separate only with 、 or line breaks
```

- At most 50, each up to 200 characters.
- They are JavaScript regular expressions and ignore case. Do not write `(?i)`; it causes an error.
- When saved, the syntax is checked and the expression is given a trial run. Expressions that are too slow, such as `(a+)+$`, are rejected, because a particular long message could freeze the bot.
- The group only sees how many there are. Press 「查看正则」 to have the bot send them to you privately.

> **Note**: join answers use a different field, `joinAnswerPattern`. See [Join review](#join-review).

## User allowlist

Like moderators, people on this list are not checked.

```text
/rules add whitelist 10001            # QQ number, #short code or official ID
/rules del whitelist 10001
```

## Flooding, ads and repeat offenders

All three are off by default. The switches are under `/rules` → 「刷屏广告」. Set the numbers in the console or with commands:

```text
/rules set flood on                       # handle flooding
/rules set floodMaxMessages 12            # how many messages count as flooding, 3–100
/rules set floodWindowSeconds 10          # within how many seconds, 3–120
/rules set floodMaxRepeats 4              # repeats of the same text within 1 minute, 2–20; 0 does not check
/rules set floodActions warn,recall,mute

/rules set blockLinks on                  # block outside links
/rules set blockGroupNumbers on           # block group numbers and join links
/rules set blockCards on                  # block share cards
/rules set allowedHosts docs.qq.com       # allowed sites, subdomains included; separate with commas
/rules set adNewcomerDays 7               # check only people who joined less than 7 days ago; 0 checks everyone
/rules set adActions warn,recall

/rules set escalation on                  # heavier penalties for repeat offenders
/rules set escalationDays 30              # count violations of the last N days
/rules set escalationSteps warn,600,86400 # first, second and third time; numbers are mute seconds, kick also works
```

- First turn on 「接收所有消息」 (receive all messages) for the bot in QQ, or it cannot see ordinary messages.
- Moderators, people on the allowlist, the QQ group owner and QQ group administrators are not affected.
- Doubtful content is not punished; it only leaves a 「转人工审核」 audit record. Examples are `ASP.NET`, numbers that look like dates, and group album cards.
- "Newcomers only" looks at join records and at when a join request was approved. People with neither are treated as existing members and not checked.
- With escalation on, the number of the violation decides between warning, mute and kick. Recall still follows its own setting, and nobody is blacklisted automatically.
  Punishments that were released or successfully appealed do not count, and violations within one minute count once.

For stricter rules at certain hours, use 「时段规则」 (schedules) on the console's 「群规则」 page: up to 6 periods that may not overlap.
Once set, `/rules` shows which set is in effect. `/rules set schedules clear` removes them.

## Handling violations

The five actions are independent and can be combined freely. They run in the order recall, mute, kick, blacklist, warn:

```text
/rules set punish warn,recall,mute   # the Chinese names 警告,撤回,禁言,移出群,拉黑 work too
/rules set punish none               # do nothing
/rules set muteDuration 600          # mute seconds, at most 2592000 (30 days)
/rules set warning 本群禁止广告，请撤回并阅读群规。   # warning text; clear restores the default
```

| Action | Effect | What the bot needs |
|---|---|---|
| `warn` 警告 | Replies in the group with a punishment notice containing the warning text | Nothing |
| `recall` 撤回 | Recalls the message | Messages that are too old may not be recallable |
| `mute` 禁言 | Mutes for `muteDuration` | To be a QQ group administrator |
| `kick` 移出群 | Removes the person from the group | QQ must have enabled this ability for the bot |
| `blacklist` 拉黑 | Adds the person to the group blacklist, so later join requests are rejected. **Does not kick** | The blacklist on QQ's side also has to be enabled; without it only the bot blocks |

- If one action fails the others still run, and the reason is logged. If all fail, the audit record is marked as pending.
- Moderators and above are not checked against keywords or regular expressions.

### The notice in the group

The notice names the person, the actions actually taken and the warning text. **It never says which word matched or what was written.** That appears only in private messages to moderators and to the person affected.

Message text is not stored by default, so those private messages do not include it either. To keep it for 7 days, use `/rules set rawMessageRetentionDays 7`. Only the message that triggered the punishment is stored, up to 200 characters.

A muted person can neither press buttons nor write in the group. The notice therefore mentions another way at the bottom: message the bot privately with `/appeal #short-code`.

## Join review

Example: ask for class and name, and approve automatically when both are there:

```text
/rules set joinRequireClass on        # the answer must contain a class from the class index
/rules set joinRequireName on         # the answer must contain a name
/rules set joinDecision approve_on_match
```

`joinDecision` decides what happens:

| Value | Name on the card | Behavior |
|---|---|---|
| `manual` | 人工 | Everything is reviewed by a person (default) |
| `approve_on_match` | 命中通过 | Approve if the requirements are met, otherwise a person decides |
| `reject_on_match` | 命中拒绝 | Reject if the requirements are met, otherwise a person decides |
| `reject_on_mismatch` | 未命中拒绝 | Reject if the requirements are not met, otherwise a person decides |
| `auto_approve` | 全自动 | Approve everything regardless of requirements; college and entry-year lists still apply |

- **The blacklist comes first**: requests from people on the group or global blacklist are always rejected.
- If no requirement is set, the class index is not loaded or the regular expression is broken, a person decides. `auto_approve` ignores requirements and is not affected.
- An automatic decision only counts once QQ accepts it. If QQ does not, the request stays pending.
- People who were invited have no answer. Even with `reject_on_mismatch` they are not rejected; a person decides.

You can also require the answer to match a regular expression:

```text
/rules set joinAnswerPattern ^材化\d{4}\s+\S{2,4}$
/rules set joinAnswerPattern clear
```

### Review opinion

For requests that need a person, `/pending` and the pushed card include the bot's assessment:

```text
审核意见（按当前入群规则自动生成）：
  识别到：班级 材化2211（材料化学 / 化学与生命科学学院 / 2022 级）、姓名 张三
  规则要求已全部满足
  建议：通过
```

It says which class and name were recognized, whether the requirements are met, and what the bot suggests (here: approve).
Only moderators see it. Turn it off with `/rules set joinReviewOpinion off`.

### Rejection reasons

When a request is rejected automatically, the applicant sees a specific reason, such as 「未识别到姓名。请补充姓名后重新申请。」 (no name found; add your name and apply again).
The reason never reveals the class index, college lists or your regular expression. The same reason is used when a moderator presses 「拒绝」 (Reject) or sends `/reject` without one.

### Checking against a roster

A group admin imports a roster in the console under 「群规则」 → 「入群审批」 and then turns on `/rules set joinRequireListed on`.
If name and class do not match the roster, a person decides; the request is **never rejected automatically**. Without a roster, or after it expires, everything goes to a person (ADR-0095).

An imported roster cannot be viewed again and is deleted automatically when it expires.

### Notifications and reminders

```text
/rules set notifyAutoApproved on      # also send a read-only card for requests handled automatically; by default only those needing a person are sent
/rules set joinRemindHours 6          # remind privately when a request has waited 6 hours, 1–168; 0 never reminds (default)
```

Both go only to people subscribed to 「入群申请」 (join requests) in `/notify`.
Each request triggers one reminder at most, and none are sent between 11 p.m. and 8 a.m. (ADR-0096).

## Class index

Classes, majors and colleges come from an index file built from data exported by the school:

```bash
pnpm class:index     # reads data/class.json, writes data/class-index.json and data/class-index.sqlite
```

- By default only entry years 2022 to 2026 are kept. The range and file paths are in [Configuration](./CONFIGURATION.md#class-index).
- The bot reads the JSON file. The SQLite file is only for offline analysis.
- **Restart the bot after rebuilding the index.** Changing rules does not need a restart.
- `data/` is not in Git, so real class data is never committed.

### Which answers are recognized

An answer must lead to exactly **one** class in the index. Spaces, punctuation and order do not matter. With `材化2211` and `软件工程2301` as examples:

| Answer | Result |
|---|---|
| `22级材化11班`, `材化22级十一班`, `材化202211`, `材料化学2211`, `计科 23-1` | Same as writing the standard name |
| `软工2301`, `23级软工1班`, when the abbreviation fits only one class in the whole index | Matched by inference, which the review opinion states. It can be approved automatically but is **never rejected automatically because of it** |
| A label such as 「师范」 or 「中外合作办学」 left out | The class without a label, or the only one with a label, matched by inference |
| A wrong character, a class number that does not exist, no entry year, two classes, an abbreviation that fits several classes, a non-Chinese name | A person decides; the review opinion quotes what was written |
| No class, only a major or college, or an entry year outside the index | Does not meet the requirement; handled by `joinDecision` |

- The index contains classes, not students, so it **cannot confirm that a person belongs to a class**. To check people, use a [roster](#checking-against-a-roster).
- If people use a name that differs from the standard one, a global super admin can add an alias. See [Class and college aliases](./COMMANDS.md#class-and-college-aliases-alias).

## College and entry-year lists

```text
/rules set allowColleges 化学与生命科学学院     # colleges allowed
/rules set denyColleges 环境科学与工程学院      # colleges denied
/rules set allowYears 22,23                  # entry years allowed
/rules set denyYears 26                      # entry years denied
```

You can also pick them on the 「名单筛选」 card. An empty allow list means no limit. **The deny list wins over the allow list.**

- Lists are strict: requests that do not fit are rejected, even with `approve_on_match` or `auto_approve`. Only with `manual` does a person still decide, and the review opinion gives the reason.
- If the class is written in a doubtful way, a person decides. If no class is written, college and year are unknown: with an allow list the request counts as not fitting; with only a deny list it is let through.
- If the class index is not loaded, a person decides, and the card offers typing the college instead.

## Welcoming new members

When someone joins, the bot mentions them in the group and sends a welcome card. Off by default. No private message is sent.

```text
/rules set welcome on
/rules set welcomeMessage 欢迎 {成员} 加入本群     # {成员} becomes an @ of the member; clear restores the default
/rules set welcomeButtons on                     # adds buttons for the group rules, the profile and events
/rules set groupRulesText 一、不发广告……          # text behind the 「查看群规」 button, at most 1500 characters; clear empties it
```

- The placeholder must be written exactly as `{成员}`.
- On the card: `/rules` → 更多设置 → 迎新.
- What a button shows is sent privately to the person who pressed it, and in the group only if the private message fails (ADR-0097).
- 「查看群规」 is hidden when no group rules are written, 「查看活动」 when no event is open.
- The buttons require QQ's custom button permission for the bot.

## Main switch and other settings

Write switches as `on` or `off`. `true`, `false`, `1`, `0` and the Chinese `开`, `关`, `启用`, `停用`, `是`, `否` also work.

| Field | Purpose |
|---|---|
| `enabled` | Main switch of the group. When off, messages are not checked and join requests are not handled automatically. Management commands still work |
| `wordFilter` | Keyword filter. When off, matches are ignored and the keywords are kept |
| `joinAudit` | Automatic handling of join requests. When off, a person decides everything; `/pending`, `/sync` and `/approve` still work |
| `autoApprove` | Approve everything automatically. Only works when `joinDecision` is `manual` and both `enabled` and `joinAudit` are on |
| `export` | Only stored and shown; it does not affect exports. Roles decide who can export |
| `rawMessageRetentionDays` | Days to keep the text of messages that triggered a punishment. `0` does not store it, `-1` keeps it forever |

## Example

Send these in the group one by one:

```text
/bind group 654321
/rules set keywords 广告,刷屏,加群,代刷
/rules set warning 本群禁止广告与刷屏，请撤回并阅读群规。
/rules set punish warn,recall
/rules
```

Later, send only the line you want to change. Other fields stay as they are.

To confirm it works:

1. Send a message containing a keyword from an **ordinary member's** account. Moderators and above are not checked, so your own account will not show anything.
2. A punishment notice should appear. If recall is on, the message is recalled first.
3. Send `/audit`. You should see `moderation:warn` or `moderation:recall`.

If you would rather not test in the group, use 「规则测试」 (Try it) on the console's 「群规则」 page. Enter a message or a join answer to see the decision without anything happening.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../images/rule-try-dark.png">
  <img src="../images/rule-try-light.png" alt="Result of a try: recall and a one-day mute, with the matching rules listed">
</picture>

## Field reference

Field names in `/rules set` ignore case. Every field also has a Chinese alias, listed in the [Chinese version](../GROUP-RULES.md#字段速查).

### Message checks

| Field | Value | Default |
|---|---|---|
| `enabled` | on / off | on |
| `wordFilter` | on / off | on |
| `keywords` | List | empty |
| `exceptions` | List | empty |
| `regex` | List separated by 、 or line breaks | empty |
| `whitelist` | List; better use `/rules add whitelist` | empty |
| `punish` | `warn`, `recall`, `mute`, `kick`, `blacklist`, or `none` | `warn` |
| `muteDuration` | 0–2592000 seconds | 600 |
| `warning` | Text | built-in text |
| `rawMessageRetentionDays` | `-1`, `0` or a number of days | 0, see [Platform settings](./CONFIGURATION.md#platform-settings-hot-settings-config) |

### Flooding, ads and repeat offenders (fields)

| Field | Value | Default |
|---|---|---|
| `flood` | on / off | off |
| `floodMaxMessages` | 3–100 | 12 |
| `floodWindowSeconds` | 3–120 seconds | 10 |
| `floodMaxRepeats` | 2–20, or 0 | 4 |
| `floodActions` | Same as `punish` | `warn,recall,mute` |
| `blockLinks` | on / off | off |
| `blockGroupNumbers` | on / off | off |
| `blockCards` | on / off | off |
| `allowedHosts` | List of domains | empty |
| `adNewcomerDays` | 1–365, or 0 | 0 |
| `adActions` | Same as `punish` | `warn,recall` |
| `escalation` | on / off | off |
| `escalationDays` | 1–365 | 30 |
| `escalationSteps` | Up to 6 steps: `warn`, `kick` or mute seconds | `warn,600,86400` |
| `schedules` | Only `clear`; everything else is set in the console | empty |

### Joining

| Field | Value | Default |
|---|---|---|
| `joinAudit` | on / off | on |
| `joinDecision` | See [Join review](#join-review) | `manual` |
| `autoApprove` | on / off | off |
| `joinRequireClass` | on / off | off |
| `joinRequireName` | on / off | off |
| `joinRequireListed` | on / off | off |
| `joinAnswerPattern` | Regular expression | empty |
| `joinReviewOpinion` | on / off | on |
| `notifyAutoApproved` | on / off | off |
| `joinRemindHours` | 1–168 hours, or 0 | 0 |
| `allowColleges`, `denyColleges` | List of colleges | empty |
| `allowYears`, `denyYears` | List of two-digit entry years | empty |

### Welcome and others

| Field | Value | Default |
|---|---|---|
| `welcome` | on / off | off |
| `welcomeMessage` | Text, may contain `{成员}` | built-in text |
| `welcomeButtons` | on / off | off |
| `groupRulesText` | Text, at most 1500 characters | empty |
| `export` | on / off | off |

List and text fields accept `clear` or `reset` to empty them or restore the default.

## Common problems

| Symptom or message | Cause and fix |
|---|---|
| `权限不足：需要群管理员或以上权限。` (not enough permission) | Changing rules requires a group admin; moderators can only view |
| `请先绑定 QQ号`, `请先绑定本群` (bind first) | Send `/bind qq <QQ number>`; a group admin sends `/bind group <group number>` in the group |
| `设置失败：未知字段：…` (unknown field) | The field name is wrong; compare with the [field reference](#field-reference) |
| A private message asks for a group number | Put the group number before the field; use `all` for global rules |
| Keywords are set but nothing happens | Check in `/rules` that the bot and the keyword filter are on; whether the sender is a moderator; whether 「接收所有消息」 is on in the bot's profile |
| A match does not kick or blacklist | QQ has not enabled that ability, or the bot is not a QQ group administrator. The log has the reason |
| Join requests are not handled automatically | Whether `joinDecision` is `manual`, whether any requirement is set, whether the class index file exists |
| The review card shows the answer as 「（未填写）」 (empty) | The group has no join question, or the person was invited |
| The class was given but the opinion says it is missing | It does not lead to exactly one class, see [Which answers are recognized](#which-answers-are-recognized); you can add an alias |
