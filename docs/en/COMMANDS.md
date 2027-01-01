# Command reference

[中文](../COMMANDS.md) | English

Every bot command, the role it needs and how it behaves. In QQ, send `/help` or `/help <command>` for a version limited to what you may use.

Group rules have their own document, [Group rules](./GROUP-RULES.md). For deployment, backup and troubleshooting see [Operations and deployment](./OPERATIONS.md); for settings see [Configuration](./CONFIGURATION.md).

The bot answers in Chinese. Button names are quoted as they appear, with an explanation. Where a word in a command must be Chinese, this document says so.

## Contents

- [All commands](#all-commands)
- [Rules to know first](#rules-to-know-first)
- [Help and menus (`/help`, `/menu`)](#help-and-menus-help-menu)
- [FAQ (`/faq`)](#faq-faq)
- [Personal profile (`/profile`)](#personal-profile-profile)
- [Appeals (`/appeal`)](#appeals-appeal)
- [Join approval (`/pending`, `/approve`, `/reject`, `/sync`)](#join-approval-pending-approve-reject-sync)
- [Group rules (`/rules`)](#group-rules-rules)
- [Punishments (`/punish`)](#punishments-punish)
- [Blacklist (`/blacklist`)](#blacklist-blacklist)
- [Events (`/activity`)](#events-activity)
- [Notifications (`/notify`)](#notifications-notify)
- [Scheduled messages (`/announce`)](#scheduled-messages-announce)
- [Polls (`/vote`)](#polls-vote)
- [Forms (`/form`)](#forms-form)
- [Reports and feedback (`/report`, `/feedback`)](#reports-and-feedback-report-feedback)
- [Audit and export (`/audit`, `/export`)](#audit-and-export-audit-export)
- [Looking up IDs (`/whois`)](#looking-up-ids-whois)
- [Class and college aliases (`/alias`)](#class-and-college-aliases-alias)
- [Platform settings (`/config`)](#platform-settings-config)
- [Console sign-in (`/admin`)](#console-sign-in-admin)
- [Status and restart (`/status`, `/restart`)](#status-and-restart-status-restart)
- [Stop and silence (`/stop`, `/start`)](#stop-and-silence-stop-start)
- [Data migration (`/migrate`)](#data-migration-migrate)
- [Deleting and exporting personal data (`/data`)](#deleting-and-exporting-personal-data-data)
- [Self-check and test commands](#self-check-and-test-commands)

## All commands

| Command | Purpose | Lowest role |
|---|---|---|
| `/help` `/menu` | Command help, button menus | None |
| `/bind` | Bind your QQ number, bind the current group | None; binding a group needs a group admin |
| `/faq` | Common questions | None |
| `/profile` | Name, student ID, class and so on | None |
| `/myperm` | See your own permissions | None |
| `/activity` | See events and sign up; create and manage events | None; managing needs a group admin or the event's creator |
| `/appeal` | Appeal your own punishment | None |
| `/form` | Fill in forms; create, send and close them | None; managing needs a group admin |
| `/report` `/feedback` | Report someone or give feedback privately | None; the switch needs a group admin |
| `/pending` `/sync` | See pending join requests, fetch missing ones from QQ | Moderator |
| `/approve` `/reject` | Decide join requests | Group admin |
| `/rules` | Group rules | Moderator to view, group admin to edit, global super admin for global rules |
| `/punish` | Punishments and adjustments | Moderator |
| `/blacklist` | Group and global blacklists | Moderator; global super admin for the global list |
| `/audit` | Audit records | Moderator |
| `/status` | Status of this group | Moderator; process details need a global super admin |
| `/test` | Check that the bot can send and receive | Moderator |
| `/admin` | Get a sign-in link for the console | Moderator, private message |
| `/notify` | Subscribe to private notifications | Depends on the topic, see [Notifications](#notifications-notify) |
| `/announce` | Send messages to the group on a schedule | Group admin |
| `/vote` | Start, view and end polls | Group admin; anyone may vote |
| `/export` | Export audit records | Group admin |
| `/perm` `/whois` `/alias` | Grant roles, look up IDs, class aliases | Global super admin |
| `/config` `/data` `/migrate` | Platform settings, personal data, old data migration | Global super admin, private message |
| `/restart` `/stop` `/start` | Restart, silence, resume | Global super admin; `/stop` and `/start` only in private messages |
| `/testmenu` `/testat` | Try buttons and @ mentions | Global super admin |

"None" means no role is required, but most commands still require binding your QQ number first, see the next section.
Every command also has Chinese aliases, listed in the [Chinese version](../COMMANDS.md#指令一览).

## Rules to know first

### Binding QQ and group numbers

QQ only gives the bot an internal ID. The bot cannot look up the QQ number behind it, so it has to be bound once by hand:

```text
/bind qq <QQ number>                            # bind yourself
/bind group <group number>                      # a group admin binds this group, in the group
/bind user <official ID> <QQ number>            # a global super admin binds any user
/bind groupid <official group ID> <group number> # a global super admin binds any group
```

| Command | What must be bound |
|---|---|
| `/help`, `/menu`, `/bind`, `/faq`, `/appeal`, `/form`, `/report`, `/feedback` | Nothing |
| `/profile` | Your QQ number |
| All others | Your QQ number; in a group, the group as well |

- One QQ number belongs to one person. Binding it again replaces the old binding.
- After binding, commands accept QQ and group numbers directly, for example `/perm grant mod 654321 123456789`.

### Roles and permissions

```text
/myperm                                                          # your own permissions

# global super admins only
/perm list [group number|#group code]
/perm grant|revoke super <QQ number|official ID>                         # global super admin
/perm grant|revoke gsuper [group number|#group code] <QQ number|official ID>  # group super admin
/perm grant|revoke admin [group number|#group code] <QQ number|official ID>   # group admin
/perm grant|revoke mod [group number|#group code] <QQ number|official ID>     # moderator
/perm grant mod [group number|#group code] <QQ number|official ID> 30d        # revoked automatically after 30 days
```

| Ability | Global super admin | Group super admin | Group admin | Moderator | Member |
|---|---|---|---|---|---|
| Grant roles, global rules, platform settings, look up IDs, aliases, bind others | ✅ | ❌ | ❌ | ❌ | ❌ |
| Decide requests, edit rules, bind the group, manage events, schedule messages, export | ✅ | Own group | Own group | ❌ | ❌ |
| Pending requests, sync, audit, punishments, blacklist, status; rules read-only | ✅ | Own group | Own group | Own group | ❌ |
| Sign in to the console | ✅ | Own group | Own group | Own group | ❌ |
| Help, menus, profile, appeals, event sign-up | ✅ | ✅ | ✅ | ✅ | ✅ private message |

- Roles are always granted by hand with `/perm`. Owning a QQ group does not give anyone a role.
- A group super admin has the highest role in that one group and no abilities across groups.
- The three group roles can have a limit of 1–3650 days. They end the moment it runs out, which is audited. Global super admins cannot have a limit.
- Granting a role again replaces the limit. Without a number of days it becomes permanent.
- The last global super admin cannot be revoked. Where the first one comes from is in [Initial global super admin](./CONFIGURATION.md#initial-global-super-admin).

### Which group messages get a response

| Sender | Message | Bot |
|---|---|---|
| Moderator and above | A command starting with `/`, with or without an @ | Runs it and replies |
| Moderator and above | An @ of the bot, with or without text | Replies with the common menu |
| Member | Any command, an @ of the bot, ordinary messages | **No reply at all**, not even a permission error |
| Member | A message that matches a keyword, regular expression, flood or ad rule | Handled according to the [group rules](./GROUP-RULES.md) |

- **Members should message the bot privately.** `/help`, `/profile`, `/appeal`, `/activity` and others work there (ADR-0074).
- Members can sign up, vote and appeal with buttons in the group; these take effect at once. For other buttons see [What buttons do](#what-buttons-do).
- What counts is the role granted with `/perm`, not the person's status in QQ.
- One message gets at most one card. Images, files, voice messages and @everyone never trigger a reply.
- The first time a member messages the bot privately, they receive the common menu once.

**Commands without an @ do nothing in the group?** A QQ group administrator has to turn on 「接收所有消息」 (receive all messages) on the bot's profile page. Send `/status` and look at 「全量消息模式」 (all-messages mode):
「已开启」 means messages without an @ are received, 「未开启」 means only messages with an @ are, and 「未知」 means the bot has not received a switch event yet.

### What buttons do

| Where | Buttons | What happens |
|---|---|---|
| Group | Requests, punishments, rules, managing events, menus, paging | Fills the command into the input box; you send it yourself, so the group sees who did it (ADR-0116) |
| Group | Sign up, cancel, event details, subscribe, vote, fill in a form, appeal, welcome card | Takes effect at once, also for members |
| Private | Anything that needs confirmation: remove, blacklist, restart, reset rules | Fills in the command; sending it is the confirmation |
| Private | Everything else, including sign up and cancel | Takes effect at once; signing up and cancelling ask first |

A few buttons with no matching command, such as 「词表」 (view the keyword list), still act at once in the group. The reply mentions the person who pressed.

### Leaving out the group number in private messages

Commands that need a group can be sent privately without the group number (ADR-0076):

| Groups you manage | Viewing: `/status`, `/pending`, `/export` | Acting: `/rules`, `/punish`, `/perm`, `/sync`, `/announce` |
|---|---|---|
| One | Shows that group | Acts on that group |
| Several | One summary line per group; press 「进入」 for details | Asks you to choose the group first |
| None | Asks for a group number | Asks for a group number |

- When a global super admin sends just `/rules` privately, it shows the **global rules**. Press 「选择群」 or send `/rules list` to open one group.
- For `/announce`, put the group number before the action, for example `/announce 654321 on 1`.

### Short codes

The bot gives every person, group, request, punishment and event a six-character code such as `#M7K2Q9`, used instead of the long official ID.

| Object | Shown as | Accepted in commands |
|---|---|---|
| User | QQ number if bound, otherwise the short code | QQ number, `#short code`, official ID |
| Group | Group number if bound, otherwise the short code | Group number, `#short code`, official ID |
| Join request, punishment, appeal, event | Short code | `#short code` |

Short codes are unique, so with one you do not need the group number. Case does not matter when typing.

### Paging

Lists have 「上一页」 and 「下一页」 (previous and next) buttons. You can also add `+page` to the command, for example `/pending +2` or `/audit 20 +2`.

## Help and menus (`/help`, `/menu`)

```text
/help                commands you can use
/help <command>      details of one command, e.g. /help rules
/menu                common menu: help, profile, permissions, events, appeals
/menu activity       events
/menu admin          management menu (moderators and above)
/menu review         moderation only (group admins and above)
/menu ops            event management only (group admins and above)
/menu super          super admin menu (global super admins, private message only)
```

Buttons in the management menu:

| Role | Buttons |
|---|---|
| Moderator | Pending requests, punishments, blacklist, group rules, audit, status, sync, self-check; in private messages also console sign-in |
| Group admin | All of these, plus scheduled messages, polls, forms and notifications |

- `/help rules` in a group includes the current values of its rules.
- **The default menu in a group does not show management entries.** Send `/menu admin` for them. In private messages 「管理菜单」 (management) and 「超管菜单」 (super admin) are shown directly.
- Without QQ's custom button permission, menus become text. Everything still works.

### The menu above the private message box

A global super admin can turn it on from the console's 「私信」 (Private messages) page. It has 「活动」 (events), 「申诉」 (appeals) and 「更多」 (more), which contains the FAQ, your profile, binding a QQ number, the common menu and help.
Pressing an entry only fills the command into the input box. You still have to send it, which is how QQ works.

## FAQ (`/faq`)

For members messaging the bot privately. Global super admins write the entries on the console's 「私信」 page, and all groups share them.

- `/faq` lists all questions. Press a number to read the answer.
- You can also just ask. If the text equals a question or mentions its keyword, that entry is answered.
- If several match, the one with the longer keyword wins. If that does not decide it, the bot lists them for you to choose. No match, no reply.
- When a moderator or above sends `/faq` in a group, the result is sent privately.

## Personal profile (`/profile`)

Used for event sign-up and identity checks, and filled in by each user.

```text
/profile                              # view
/profile set 材化2211 张三 22123456789  # everything at once, any order or separator
/profile set name 张三                 # name
/profile set id 22123456789            # student ID
/profile set class 材化2211             # class
/profile set college 材料科学与工程学院   # college
/profile set year 22                   # entry year
/profile set name clear                # clear one item
/profile clear                         # clear everything
```

- The student ID has 11 digits. The first two are the entry year, 22 to 26.
- Write the entry year with two digits. `2022` is rejected.
- The class must be in the class index. It fills in the college, which you can change afterwards.
- When everything is given at once, 11 digits are taken as the student ID, text found in the class index as the class, and the remaining 2–4 Chinese characters as the name.
  If something is not recognized or two classes are found, **nothing is saved**, and the bot suggests the form `class=材化2211 name=张三`.
- Signing up for an event requires name, student ID and class.
- When a moderator or above sends `/profile` or `/myperm` in a group, the result is sent privately only.

## Appeals (`/appeal`)

```text
/appeal <#punishment code> [reason]    # only for your own punishments
/appeal list                           # appeals you submitted
```

- The punishment notice in the group has a 「我要申诉」 (appeal) button that only the person affected can press. The rest happens in private messages, and the group never sees the appeal.
- **A muted person cannot press buttons in the group.** Message the bot privately with `/appeal #short-code`.
- Group admins, group super admins and global super admins are all notified. Moderators are notified one at a time: after 15 minutes without action the appeal passes to the next one. Change the time with the hot setting `appealHoldMinutes`.
- A moderator can accept or dismiss the appeal, or adjust the punishment. Accepting releases the punishment. The person is told the result privately.
- A punishment can have only one open appeal at a time.

## Join approval (`/pending`, `/approve`, `/reject`, `/sync`)

```text
/pending [group number|#group code] [+page]   # pending requests, each with approve and reject buttons
/approve <#request code>                      # approve
/reject <#request code> [reason]              # reject; without a reason, the bot states what is missing
/sync [group number|#group code]              # fetch missing requests from QQ, once per 30 seconds per group
```

- A request is only done once QQ accepts the decision. If QQ does not, the request stays pending and the reason is shown.
- If two people handle the same request at once, only the first one counts, and the other sees 「已有人在处理」 (ADR-0077).
- The rejection reason is sent to the applicant and can have up to 120 characters.
- If the applicant left the group before, the card says when. The bot only knows whom it removed itself; otherwise it cannot tell leaving from being removed (ADR-0088).

Setting up automatic decisions is described in [Join review](./GROUP-RULES.md#join-review).

### The request card

Group admins subscribed to 「入群申请」 (join requests) in `/notify` receive a private card like this:

```text
新的入群申请                                  New join request
群：654321                                   Group
申请人：#U3F7K2（小明）                        Applicant
入群问题：请回答班级+姓名                       Join question
回答：材化2211 张三                           Answer
申请ID：#M7K2Q9                              Request ID

审核意见（按当前入群规则自动生成）：             Review opinion (from the current join rules)
  识别到：班级 材化2211（…）、姓名 张三          Recognized: class and name
  规则要求已全部满足                           All requirements met
  建议：通过                                  Suggestion: approve

[ 同意 ] [ 拒绝 ] [ 自定义理由 ]
```

| Button | Effect |
|---|---|
| 同意 (Approve) | Fills in `/approve #M7K2Q9`; approves once you send it |
| 拒绝 (Reject) | Fills in `/reject`; once sent, rejects and states what is missing |
| 自定义理由 (Own reason) | Fills `/reject #M7K2Q9 ` into the input box; add your reason and send |

By default only requests that need a person are sent. To hear about those the bot handled itself, use `/rules set notifyAutoApproved on`.
Someone who turned off 「允许主动发送」 (allow messages from the bot) in QQ receives nothing, but the requests are still in `/pending`. Try `/notify test` to see whether messages arrive.

### Expiry and missed requests

- A request nobody handles within 7 days is marked expired and leaves the pending list. Change this with the hot setting `joinRequestTtlDays`.
- Every 10 minutes the bot compares its list with QQ. Missed requests are added and handled by the group rules, and those QQ no longer has are marked expired.
  Change the interval with the hot setting `joinSyncIntervalMs`.
- If QQ gives no answer text for an added request, it is not rejected automatically; a person decides.
- Expiry only changes the status. `/whois <#request code>` still finds the record.

## Group rules (`/rules`)

```text
/rules                                     # this group's rules, editable on the card
/rules set keywords 广告,刷屏                # change one field
/rules set punish warn,recall,mute          # what happens on a violation
/rules set joinDecision approve_on_match    # approve join requests that meet the requirements
/rules all                                  # global rules (global super admin)
```

Keywords, regular expressions, flood and ad control, join review, lists and welcome messages, with all fields, are in [Group rules](./GROUP-RULES.md).

## Punishments (`/punish`)

```text
/punish list [+page]                                # recent punishments in this group
/punish <#punishment code>                          # one punishment, with action buttons
/punish release <#punishment code> [note]           # release
/punish mute <#punishment code> <seconds>           # change the mute, 0 ends it
/punish kick <#punishment code>                     # remove from the group
/punish blacklist <#punishment code> [global] [reason]  # blacklist, only this group by default
```

The notice card sent to moderators has the same actions:

| Button | Effect |
|---|---|
| 解除处罚 (Release) | Ends the mute and the blacklisting. Recalled messages and removals cannot be undone |
| 禁言时长 (Mute duration) | 10 minutes, 1 hour, 1 day or 7 days |
| 移出群 (Kick) | Fills in the command; removes the person once you send it |
| 拉黑本群 (Blacklist here) | Fills in the command; once sent, removes the person and adds them to the group blacklist |
| 拉黑全局 (Blacklist everywhere) | Fills in the command; once sent, removes the person from every bound group and adds them to the global blacklist. Only global super admins see it |
| 详情 (Details) | Shows the card again |

Every adjustment is audited. A record stores only the rule that matched and the actions, not the message text by default, see [The notice in the group](./GROUP-RULES.md#the-notice-in-the-group).

## Blacklist (`/blacklist`)

Join requests from people on the blacklist are rejected, before any other rule. If they are already in the group they are removed.

```text
/blacklist                                            # in a group: its list; privately: groups you manage, or the global list for global super admins
/blacklist list global [+page]                        # global blacklist
/blacklist add <QQ number|#code> [30d] [reason]        # add to this group's list; permanent without a number of days
/blacklist add global <QQ number|#code> [30d] [reason] # add to the global list
/blacklist del <QQ number|#code> [global]              # remove
```

| Scope | Affects | Role |
|---|---|---|
| Group | Only this group; the bot also tries to blacklist in QQ | Moderator |
| Global | Every group bound to the bot | Global super admin |

- Days can be 1–3650. After that the person is no longer blocked, and the bot lifts the blacklisting in QQ. It does not bring them back into the group.
- If QQ refuses, the bot tries a few more times, then writes it to the audit records. You then have to lift it in the group by hand.
- Blacklisting by rules such as keywords or flooding, and from a punishment card, is permanent.

## Events (`/activity`)

Group admins publish events and members sign up with a button.

```text
# view and sign up
/activity                                    # events in this group
/activity list 654321                        # events of another group
/activity info #A7K2Q9                       # details
/activity join #A7K2Q9 [note]                # sign up
/activity quit #A7K2Q9                       # cancel your sign-up

# create and publish
/activity create 迎新晚会                      # new draft, returns the settings card
/activity set #A7K2Q9 capacity 50             # change one field, see below
/activity bind #A7K2Q9 654321                 # add a group to publish to
/activity unbind #A7K2Q9 654321               # remove a group
/activity open #A7K2Q9                        # open sign-up and send the card to every group
/activity close #A7K2Q9                       # close sign-up
/activity cancel #A7K2Q9                      # cancel the event and tell everyone signed up or waiting

# manage
/activity signups #A7K2Q9 [+page] [full]      # sign-up list; full adds student ID and college
/activity copy #A7K2Q9 [new title]            # copy into a new draft without sign-ups and times
/activity share #A7K2Q9                       # get a share link
/activity preview #A7K2Q9                     # preview the card
/activity resend #A7K2Q9                      # send the card again to every group
/activity release #A7K2Q9                     # release one place
/activity stats #A7K2Q9                       # statistics image
/activity export #A7K2Q9                      # CSV list, sent only to you
```

Creating and managing needs a group admin or above. The creator can also manage their own event.

### Event fields

Change them with `/activity set <#code> <field> <value>`. For most fields `clear` empties the value.

| Field | Description |
|---|---|
| `title`, `desc` | Title, description |
| `capacity` | Number of places |
| `group` | Event group number shown on the card |
| `link` | Adds a link, written as `报名入口=https://example.com/signup` (label=address); `links clear` removes all |
| `closeAt` | Sign-up deadline, written as `03-05 18:00` or `2027-03-05 18:00` |
| `startAt` | Start time, which cannot be in the past |
| `remindAt` | Sends one reminder to every group at this time |
| `remindBefore` | How long before the start to remind people who signed up, privately: `30m`, `2h` or `1d`; none by default |
| `waitlistPromotion` | How the waitlist moves up when someone cancels: `manual` (default) or `auto` |
| `notifyCreator` | Whether the creator is told about each sign-up, `on` or `off` |
| `mentionAll` | @ everyone when sign-up opens, `on` or `off`, see below |
| `allowColleges`, `denyColleges` | Colleges allowed, denied |
| `allowYears`, `denyYears` | Entry years allowed, denied |
| `questions` | Questions to answer when signing up, see [Sign-up questions](#sign-up-questions) |

- If both an allow and a deny list are set, the deny list wins. The entry year is the first two digits of the student ID. Colleges can be abbreviated: 「环境」 matches 「环境科学与工程学院」.
- @everyone works once per group per day, only in groups where the person acting is a group admin, and only after a global super admin turns on the hot setting `mentionEveryoneEnabled`.

### Cards

The card in the group shows the title, description, group number, places taken, waitlist, deadline, limits and links, with these buttons:

| Button | Effect |
|---|---|
| 我要报名 | Sign up |
| 取消报名 | Cancel your sign-up |
| 活动详情 | Details |
| 报名名单 | Sign-up list, only for people who manage the event |
| 订阅 开 / 关 | Subscribe to event notices |

Managers have three more cards:

- **Settings card**: places, college and entry-year limits, deadline, waitlist mode, sign-up notices, @everyone, target groups, preview and opening sign-up.
- **Management card**: numbers signed up and waiting, distribution by college and year, and buttons for the list, releasing places, sending the card again, statistics image, copying, sharing and cancelling.
- **List card**: 5 people per page with name, class and note. 「完整信息」 (full details) adds student ID and college.

### Sign-up and waitlist

- Fill in name, student ID and class in `/profile` before signing up.
- When all places are taken, people go to the waitlist.
- By default the waitlist moves by hand: when someone cancels, the place is held until a manager presses 「释放名额」 (release place). The first person waiting then gets it, or it becomes public if nobody is waiting.
- When the event fills up, or places are reduced until it is full, each group receives 「活动已满」 (event full) once.

### Sign-up questions

```text
/activity set #A7K2Q9 questions Team=A/B; Size=S/M/L; Note（选填）
```

At most 5 questions, separated by semicolons. `=option/option` makes a multiple choice question; the others are free text. End a question with 「（选填）」 to make it optional. This word must be in Chinese.

- After pressing 「我要报名」, the bot asks the questions one by one **in private messages**. The sign-up only counts when all are answered, and no place is held meanwhile.
- You can also answer in one line, in order, separated by `|`: `/activity join #A7K2Q9 A | L | no spicy food`.
- A free text answer can have up to 50 characters. After 30 minutes without finishing, start again.
- Answers appear only in your own receipt and the full list, and are deleted when you cancel.
- If the questions change, people already signed up do not have to answer again.

> **Note**: do not use this to collect identity card numbers, bank card numbers or passwords.

### Reminders and sharing

- `remindAt` posts in the groups. Nothing is sent if the event was cancelled, has ended or sign-up has closed.
- `remindBefore` messages people who signed up, not those waiting. It also needs `startAt`. Afterwards the creator is told how many messages succeeded and failed (ADR-0098).
- People who never messaged the bot, or who blocked its messages, receive nothing. There is no retry.
- The share link is for people outside the group: they add the bot as a friend and receive the event card (ADR-0106).
  People who are already friends may not receive it; ask them to message the bot with `/activity #code`. Download the QR code on the console's 「活动」 (Events) page.

### Who is told what

| What happens | In the group | Privately |
|---|---|---|
| Sign-up, cancelling a sign-up | Nothing | The person, with the result or the reason it failed |
| The message in the line above cannot be delivered | Only 「请先私聊机器人再试」 (message the bot first), without the result | None |
| Moving up from the waitlist | Nothing | The person who moved up |
| Opening sign-up | The event card, in every group | Subscribers to event notices; the operator gets the result per group |
| Event full | 「活动已满」 once per group | None |
| Changing or cancelling an event | Nothing | Everyone signed up or waiting |

Each person receives at most 3 event notices per day, set by the hot setting `activityNotifyDailyLimit`. `remindBefore` messages are not counted.

### Statistics image and export

- The statistics image shows sign-ups, waitlist and the distribution by college and year, and is posted to the event group. If the server lacks the drawing component it becomes text, see [Event statistics images](./OPERATIONS.md#event-statistics-images-optional).
- 「导出 CSV」 on the list card sends the file only to you, privately. If the list is too long, export it from the console's 「活动」 page.

## Notifications (`/notify`)

Choose what the bot tells you privately.

```text
/notify                      # open the panel; each topic has this group, all groups and test
/notify on|off <topic> [all] # subscribe or unsubscribe, e.g. /notify on join; in a group the default is that group
/notify test [topic]         # send yourself a test card
/notify level                # see the level each topic needs (global super admin)
/notify level <topic> <number>  # change it for all groups (global super admin); -1 for no limit
```

| Topic | When | Default level |
|---|---|---|
| 入群申请 (Join requests) | A new request needs handling | Group admin |
| 处罚与申诉 (Punishments and appeals) | A punishment, appeal, report or feedback | Moderator |
| 活动通知 (Events) | A new event is published in the group | Anyone; subscribing to all groups needs a bound QQ number |
| 每日小结 (Daily summary) | Once a day: yesterday's punishments and sign-ups and what is waiting now; skipped if all are 0 | Group admin |
| 每周小结 (Weekly summary) | Mondays, for the previous week | Group admin |
| 机器人入群, 机器人退群 (Bot joined, bot left) | The bot is brought into or removed from a group | Global super admin |
| 机器人权限变化 (Bot permissions) | The bot loses or regains a permission, with what no longer works and how to restore it | Global super admin |
| 好友变动 (Friends) | Someone adds or removes the bot as a friend | Global super admin |
| 新成员加入 (New members) | Someone joins a group | Global super admin |
| 启动报告 (Startup report) | A feature failed to load or a data migration failed at startup, a failed feature loaded on retry, or data cannot be written to the database | Global super admin |
| 未定义事件 (Unknown events) | QQ sends an event the bot does not know, once per type | Global super admin |

- Bind your QQ number with `/bind qq` first.
- Topics for global super admins are subscribed by default. Subscribe to the others yourself.
- Each notification has 「取消订阅此通知」 (unsubscribe) at the bottom. After unsubscribing you are not subscribed again automatically.
- Summaries are sent at the hour in the hot setting `digestHour`, 9 a.m. by default. If the bot is not running for the 3 hours after that, the summary is skipped.
- Levels are numbers: `110`–`140` for roles in a group, `210`–`240` for platform roles. The numbers per role are in [Admin API](../ADMIN-API.md#3-权限) (Chinese).

## Scheduled messages (`/announce`)

Send messages to your own group on a schedule. Off by default: a global super admin first turns on the hot setting `scheduledAnnounceEnabled`, and each message has to be enabled after it is created.

```text
/announce                                           # messages of this group
/announce add <minute hour day month weekday> <text> # create, disabled at first
/announce show <number>                             # preview, with the next five times
/announce send <number>                             # send now; the group really receives it
/announce on|off <number>                           # enable, disable
/announce del <number>                              # delete
/announce <group number|#group code> <action> …      # choose the group in a private message
```

Change one with `/announce set <number> <item>=<value>`:

| Item | Description |
|---|---|
| `cron` | Schedule, for example `0 9 * * *` |
| `text` | Text |
| `mode` | `text` for plain text (default), `card` for a card |
| `title` | Card title |
| `quote` | Quoted paragraph before the text, cards only |
| `btn` | Adds a button, written as `View /activity`; at most 5, cards only; `btn=clear` removes them |
| `ref` | With `on`, quotes the bot's previous message if it is less than 5 minutes old; otherwise sent normally |
| `atall` | With `on`, @ everyone, once per group per day; needs the hot setting `mentionEveryoneEnabled` |
| `image` | Only `clear`, to remove the image |

- The schedule is standard five-field cron in the server's time zone. It supports `*`, `1-5`, `0-59/10` and `8,20`; weekdays `0` and `7` are both Sunday.
  If both day and weekday are limited, either one is enough. Seconds and forms like `@daily` are not supported.
- If you do not know cron, pick the time on the console's 「定时发言」 (Scheduled messages) page.
- Images can only be uploaded in the console, as png or jpg up to 5 MB. The image is sent on its own before the text. If it fails, the text is still sent and the person who set it up is told.
- A message is sent at most once per minute. Times missed while the bot was down are not made up.
- Each group gets at most 6 per hour, set by the hot setting `scheduledAnnounceHourlyLimit`. If the limit is reached or sending fails, only the person who set it up is told.

## Polls (`/vote`)

```text
/vote new Weekend plans | Hiking | Movie | Barbecue    # start; ends after 24 hours by default
/vote new Weekend plans | Hiking | Movie | 截止 2h      # with your own deadline
/vote                                                 # polls in this group
/vote show <#number>                                  # see the votes
/vote end <#number>                                   # end early and announce the result
/vote <group number|#group code> <action> …            # choose the group in a private message
```

The deadline must start with the Chinese word `截止`; the time can be written as `30m`, `2h` or `3d`.

- The question can have 60 characters, with 2–8 options of up to 30 characters. The deadline can be 5 minutes to 30 days away. A group can have 4 polls open at once.
- Everyone has one vote. Choosing another option before the deadline changes it. Cards show only the counts, never who voted for what.
- QQ cannot edit a card after it is sent, so the numbers on the original card do not change. 「查看票数」 (see votes) posts the current result, at most once every 30 seconds.
- A poll ends by itself at the deadline and the result is announced in the group. If the bot is down at that time, it is announced afterwards.
- The bot needs QQ's custom button permission. Without it the poll is not started and the reason is given.

## Forms (`/form`)

```text
# fill in, in private messages
/form fill <#number>                                   # start, or see what you filled in
/form withdraw <#number>                               # withdraw your answers
/form mine                                             # forms you filled in

# manage, group admins
/form new T-shirts | Name; Size=S/M/L; Note（选填）       # create; open for 7 days by default
/form new T-shirts | Name; Size=S/M/L | 截止 3d          # with your own deadline
/form                                                  # forms of this group
/form send <#number>                                   # post the link to the group
/form close <#number>                                  # stop collecting
/form <group number|#group code> <action> …             # choose the group in a private message
```

- At most 10 questions, written like [sign-up questions](#sign-up-questions). The deadline is 5 minutes to 180 days away and must start with `截止`. A group can have 10 forms open at once.
- A new form is not posted automatically. Press 「发送到群」 or send `/form send`.
- One submission per person. It can be changed until the deadline and withdrawn at any time. Anyone with the number can fill it in; the bot cannot confirm that they are in the group.
- Reading answers, editing questions and exporting happen on the console's 「收集表」 (Forms) page, for this group's admins and above.
- A form cannot be created if a question mentions things like identity cards, bank cards, passwords or verification codes.

## Reports and feedback (`/report`, `/feedback`)

```text
/report <QQ number> <what happened>            # report someone; leave out the number if you do not know it
/feedback <text>                               # give feedback to the admins
/report <group number> <QQ number> <what happened>  # if you are in several groups, put the group first
/report list                                   # what you submitted; unhandled ones can be withdrawn
/report withdraw <#number>                     # withdraw one
/report on|off [group number|#group code]      # turn it on or off (group admin); off by default
```

- Private messages only. 5–500 characters, at most 5 per person in 24 hours.
- Moderators see the content but not who sent it. Group admins and above see who sent it.
- The person reported cannot see the report about them. If they never bound a QQ number, the bot cannot recognize them.
- The bot **never punishes anyone because of a report**. When a moderator marks it handled or dismissed, the sender is told privately that it is done.
- To hear about new reports, subscribe to 「处罚与申诉」 in `/notify`.

## Audit and export (`/audit`, `/export`)

```text
/audit [count] [+page]                         # audit records of this group, at most 50
/audit <group number|#group code> [count]      # another group, in a private message
/export audit [count]                          # export this group's records; 10 by default, at most 50
/export audit <group number|#group code> [count]  # another group, in a private message
```

- `/audit` needs a moderator, `/export` a group admin.
- The CSV is masked: only the first character of the operator and the target is kept. It is sent only to you, privately, and the export itself is audited.
- For longer periods or filters, use the console's 「审计」 (Audit) page.

## Looking up IDs (`/whois`)

```text
/whois                                         # in a group: the group; privately: yourself
/whois <QQ number|group number|#code|official ID>
/whois <@person>                               # @ the person in the group
/whois profile <@person|QQ number|#code|official ID>  # their profile
```

Only for global super admins. This is the only command that shows complete official IDs, so **the result is sent privately only** and the group sees nothing. If the private message fails, the group is only told to message the bot first.

`/whois <#request code>` shows everything about a join request, even an expired one.

## Class and college aliases (`/alias`)

The class index holds the school's standard names, which are often not what people say. An alias links the everyday name to the standard one and is used for profiles and join review.

```text
/alias                              # view
/alias set 环工2214 环境类2214       # add or replace
/alias set 化生学院 化学与生命科学学院
/alias del 环工2214                 # delete
```

- Only for global super admins; applies to every group.
- The target must be a class, college or major in the class index.
- Spaces are ignored. If several aliases match, the longest is used.

## Platform settings (`/config`)

```text
/config                      # value of every item, and whether it is the default or changed
/config set <item> <value>   # change one item, effective immediately
/config clear <item>         # restore the default
```

Only for global super admins, in private messages. The items are in [Platform settings](./CONFIGURATION.md#platform-settings-hot-settings-config).

## Console sign-in (`/admin`)

```text
/admin login        # get a sign-in link, valid for 10 minutes and one use
/admin status       # see whether the console is on
```

For moderators and above, in private messages. Except for global super admins, people only see their own groups in the console.

- Do not forward the link.
- A global super admin can turn off sign-in for everyone else with the hot setting `adminApiGroupLogin`.
- The console is off by default. How to turn it on, and how to sign in when the bot cannot receive private messages, is in [Admin console](./OPERATIONS.md#admin-console).

## Status and restart (`/status`, `/restart`)

```text
/status                              # status of this group (moderator)
/status <group number|#group code>   # another group, in a private message
/status proc                         # process details (global super admin)
/restart                             # open the restart card (global super admin)
/restart now                         # restart
/restart check                       # only check that the new program can start
/restart force                       # restart without the check
/restart rollback                    # go back to the previous version
```

- `/status` shows whether the bot, the message filter and join review are on, the all-messages mode, the mute duration, the version and the uptime.
- `/status proc` shows the version, memory, database, latest backup, pending writes, whether each feature works, whether the bot is silent, and whether it can roll back.

After you send `/restart now`, the bot checks that the new program can start, and only then exits and starts again, usually within seconds. It then sends you a receipt.

If the check fails, the bot **does not exit**. It keeps running the current version and tells you 「重启已取消」 (restart cancelled):

| Button | Effect |
|---|---|
| 重新检查并重启 (Check and restart) | Checks again and restarts if it passes |
| 再次检查 (Check again) | Only checks |
| 自检结果 (Result) | Shows the full result |
| 强制重启 (Force) | Restarts without checking. Use it only when you are sure the environment is the problem |

After the server or container reboots, the bot does not start by itself. systemd or Docker has to do that, see [Run it with systemd](./OPERATIONS.md#run-it-with-systemd).

## Stop and silence (`/stop`, `/start`)

If the bot sends wrong messages or punishes by mistake, make it stop first. Only for global super admins, in private messages.

| Command | Effect |
|---|---|
| `/stop 30m`, `/stop 2h`, `/stop 1d` | Silent for a while, then resumes by itself. A plain number means minutes; at most 30 days |
| `/stop forever` | Silent until you send `/start` |
| `/stop` | Opens a card: silent for 1 hour, 1 day or permanently, or stop the process |
| `/stop now` | Stops the process |
| `/start` | Resumes now |

- While silent, **the bot handles nobody's messages except those of global super admins**: no replies, no checks, no punishments, no scheduled messages and no reminders.
- Data cleanup and updates continue.
- It stays silent after a restart or update.
- 「确认停止」 (confirm stop) on the card stops the process. If systemd or Docker starts it again, the bot stays silent and tells you; send `/start` to resume (ADR-0111).

**If the bot ignores everyone, first send `/status proc`** and look for a 「停机 / 静默」 (stopped / silent) line.

## Data migration (`/migrate`)

Converts data left by old versions to the current format. Run it once after upgrading from an old version; running it again does no harm. Only for global super admins, in private messages.

```text
/migrate            # preview how many records change; 「开始迁移」 fills in /migrate run
/migrate check      # scan again
/migrate run        # run directly, for when buttons do not show
```

| Data | Becomes |
|---|---|
| Old-format values in group rules | The current format |
| The old violation setting | A combination of the five actions |
| Four-digit entry years such as `2022` | Two digits, `22` |
| Short codes with lowercase letters | New codes with digits and capitals |

- Until migrated, old-format data has **no effect**.
- SQLite is backed up automatically first. Back up PostgreSQL yourself, see [Backup and restore](./OPERATIONS.md#backup-and-restore-postgresql).
- **Replaced short codes stop working.** Take the new ones from cards or lists.
- The result takes effect immediately, without a restart.

## Deleting and exporting personal data (`/data`)

For requests such as "delete my data". Only for global super admins, in private messages.

```text
/data delete <QQ number|#code|official ID> [reason]     # preview what exists; changes nothing
/data anonymize <QQ number|#code|official ID> [reason]  # run it; the confirm button on the preview sends this
/data export <QQ number|#code|official ID>              # export this person's data, sent to you privately
```

> **Note**: anonymization cannot be undone.

Deletion works by anonymizing: the records stay and statistics are not affected, but nobody can tell whose they are.

| Data | What happens |
|---|---|
| Profile, nickname and avatar, join answers, sign-ups and their answers, form answers, punished message text, appeals and reports | Emptied and separated from the person |
| Short codes, subscriptions, notification records, votes, join and leave records, sign-in tokens | Separated from the person |
| QQ number binding | Both sides replaced |
| Blacklist, roles | **Kept**; deleting data does not lift restrictions |
| Audit records, rule change history | Kept |

Running it again reports that there is nothing left to do. Every run is audited. Retention periods are in [Data compliance](../DATA-COMPLIANCE.md) (Chinese).

## Self-check and test commands

`/test` (moderator) returns the current group, who you are and the number of pending requests, which confirms the bot can send and receive. The two below are for global super admins.

### Buttons (`/testmenu`)

`/testmenu [page]` sends a card with paging buttons, to confirm the bot receives button presses.
QQ cannot edit a sent message, so each page arrives as a new card. This is normal.

### Mentions (`/testat`)

```text
/testat              # send 3 test messages in the group
/testat all          # also @ everyone once; disturbs the whole group and works once per group per day
/testat all card     # @ everyone from a card
```

| Form | Result in tests |
|---|---|
| @ a person in a card | Works; the bot always uses this |
| @ a person in plain text | Does not work, unlike the official documentation says |
| @ everyone | Not yet tried in a real group; steps are in J78 of the [acceptance checklist](../ACCEPTANCE.md) (Chinese) |

### What QQ does not allow

The bot cannot change members' group nicknames; QQ has no API for it. If you need "class + name" nicknames, change them by hand using the class and name in the review opinion.
