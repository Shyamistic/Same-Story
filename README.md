# Same Story? for Jira

**One Jira filter kept 1 of 50 work items. Adding an empty-label check kept 49. Both queries ran successfully.**

Same Story? helps operations leads find which work a policy would drop, decide what should happen and verify that decision in Jira. Support and Finance can ask Rovo what the team approved.

[Install in Jira][jira-install] · [Judge walkthrough](docs/Judge-instructions.md) · [Privacy policy](https://same-story-jira-privacy.seasonaljam256.chatgpt.site/)

## Inspiration

“Exclude automated tests” sounded clear until we asked about an unlabeled issue. The approved policy kept it in the queue. A proposed change excluded it. A queue owner could miss work without seeing an error. Jira users have reported the same behavior in their own filters. [Atlassian Community example](https://community.atlassian.com/forums/discussion/1220794/jql-excluding-label-while-keeping-empty-label-issues-in-filter-query)

## What it does

[![Jira recording showing a live comparison returning 1 and 49 from the same sample of 50](assets/gifs/jira-queue.gif)](assets/gifs/jira-queue.gif)

**Find the missing issue.** Jira compares both clauses on the same work items. Open a dropped issue, then flip your preference and see which clause fits. The counts stay fixed.

**Settle the case before rollout.** The owner and a second reader commit to answers before reveal. Jira flags conflicting proposals, records the approved examples and lets another Jira account review them. The team can run a live JQL test or pass the approved fixture to development.

**Answer from the approved record.** In our Finance pilot, Same Story Guide found that an accepted invitation counts before first sign-in. For revoked access, it flagged an uncovered case and reported that implementation was unverified.

[![Rovo recording checking an approved Finance example and flagging an uncovered case](assets/gifs/rovo-guide.gif)](assets/gifs/rovo-guide.gif)

**Try it as a judge.** Open **Same Story decisions** from a Jira project’s **More** menu if the tab is hidden. For a fixed result on any site with a readable issue, open **Same Story?** and start private checkout practice at $75. Both paths run without model calls.

## How we built it

[![Atlassian Forge architecture from Jira policy through approval, testing and handoff](assets/gallery/06-Architecture.png)](assets/gallery/06-Architecture.png)

Forge Custom UI uses Jira permissions to run the label check. For supported free-text stories, a Forge model drafts decision tables. Deterministic code validates the tables and selects the smallest set of cases that distinguishes the supported readings in a bounded candidate pool. Forge storage binds the approval to the story revision. Rovo reads current evidence, and Atlassian MCP can collect a coding agent’s blind prediction and supply the approved fixture.

Jira Planner helps teams write requirements. Same Story? starts with an existing rule and checks what two readings would do to the same case. [Jira Planner overview](https://www.atlassian.com/blog/jira/introducing-jira-planner)

## Challenges we ran into

A tie can hide an unlabeled issue just outside the sample. The preview lists missing label groups and withholds an empty-label recommendation when it has no example. It checks up to 50 recent visible items. Editing the story also makes the earlier approval stale, so Rovo and MCP look for a current one.

## Accomplishments that we're proud of

- **Live Jira test.** The original clause passed **2/3** approved cases. The empty-label check passed **3/3**. These are test scores, separate from the 1 and 49 items returned by the preview.
- **Separate Jira installation.** An external agent reproduced both workflows on another site. The checkout passed **2/4 before discounts** and **4/4 after discounts** on four approved synthetic orders.

## What we learned

“Does this policy look clear?” got us agreement. “Does this unlabeled issue belong in the queue?” exposed the decision the team still needed to make.

## What's next for Same Story?

Pilot with support and operations teams on their own policies. Measure how quickly they find the first missed item, how often they resolve an uncovered case and whether an approved example catches a later implementation mistake.

**Codegeist 2026 · Apps for Business Teams · Best Agents (Rovo)**

<!-- Developer setup below. The Devpost version ends here. -->

## Develop and test

Use Node.js 22. Run `npm ci`, `npm test` and `npm run build`. The app entry points are in [manifest.yml](manifest.yml), Jira and Forge integration in [src](src), and Custom UI in [web](web).

To deploy your own copy, register a separate app in a Forge developer space you control, then deploy and install it on your Jira test site using the Forge CLI. The shipped manifest identifies the competition app. The judge walkthrough uses the hosted release. [Forge setup](https://developer.atlassian.com/platform/forge/getting-started/)

[jira-install]: https://developer.atlassian.com/console/install/921a7aea-2de7-4c39-bf02-758bff89130c?signature=AYABeOnMaaFLb3kcPt4xXO%2FxbOQAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB2YKVmKwjG%2BFGpQxjcz6mVgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDAzeP9pzST5r7mm%2FRgIBEIA7l1WgmN%2FoOgtV%2BLOYt7aAVippcrcRPO23rYMQddyI3fOLi%2Fv4dQZAaVi0wSVHiytxOzhfcAUDwUMahXYAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgH1iZg5t7qtk7ILwF3nZCz2AAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMa9RduWvOxY%2BKJEifAgEQgDviaZhYicx2TXfI6%2FY%2FObM9a6QqW4NGK6RzOcU704nXwiIIlWRSwIgcA%2F444iMbDBi4L5%2FXfM3wDfuSbAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAbZ8zGERrBG8fAELUwd1s0EAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAy0OsxFSI4IL2qEzjUCARCAOwsqHNO81HLAJU9kCCXoTiIWyLj56PybTj5%2FhP9v77nVg2jHtmpAcUsCHDYlCh%2FygKOVUiwdYtMOu4tiAgAAAAAMAAAQAAAAAAAAAAAAAAAAAGVcVXwZ7ysRcHDPtmk16i3%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADIKx8RvFe09wuosafrmX%2FeApl3rC7LhhBuKeAuWXCRsr%2BMpi4jRD%2BvA%2B3%2F33WRIBr%2FbWuUwXsBTu6RuU%2B41D%2Fb07p0%3D&product=jira
