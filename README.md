# Same Story? for Jira

<img align="right" src="assets/Same-Story-Thumbnail.png" width="30%" alt="One ticket takes two paths through Jira" />

**“Hide automated tests.” Would you expect 48 unlabeled tickets to disappear too?**

In our Jira demo, one filter returned **1 of 50** issues. Adding `OR labels IS EMPTY` returned **49 of 50**. Both queries ran successfully.

Same Story? helps operations leads spot missing work, agree on the disputed case and turn that decision into a test.

[Watch the demo](https://youtu.be/MiE_pyycwbE) · [Install in Jira][jira-install] · [Judge walkthrough](docs/Judge-instructions.md) · [Privacy policy](https://same-story-jira-privacy.seasonaljam256.chatgpt.site/)

## Inspiration

Imagine starting a support shift with one ticket in your queue. How would you know to look for the other 48? [A Jira user asked how to keep that work visible](https://community.atlassian.com/forums/discussion/1220794/jql-excluding-label-while-keeping-empty-label-issues-in-filter-query).

**Would it happen outside our demo?** We tested 150 unresolved bugs across three public Atlassian projects. Our example triage queue should include every bug except those tagged `accessibility`. The original filter showed **52 of 149 eligible bugs**. Including empty labels showed **all 149**. [Inspect the 97 additional matches and rerun the queries](docs/Queue-evidence.md).

<br clear="right" />

## What it does

[![Jira reveals 48 tickets missing from one filter](assets/gifs/jira-queue.gif)](assets/gifs/jira-queue.gif)

**Inspect the difference.** In **Same Story decisions**, compare both filters on your project. Open a missing ticket. Reverse your preference and watch the recommendation change while the counts stay fixed.

**Resolve a conflict.** Our draft dropped unlabeled tickets. The approved policy kept them. Jira shows the disagreement side by side. A teammate can review the decision and the owner can test it on real issues.

**Ask Rovo.** In our Finance pilot, Same Story Guide confirmed a seat became billable on acceptance, before first sign-in. It flagged revoked access as uncovered and implementation as unverified.

[![Rovo checks a billing decision and flags missing evidence](assets/gifs/rovo-guide.gif)](assets/gifs/rovo-guide.gif)

**Try it solo.** On a Jira issue, open **View app actions → Same Story?** Set private practice to $75. Should a $78 cart with a $10 coupon ship free? Lock your answer, reveal, approve and run both checkouts. Reverse your answer in a new round and the other one passes. No model calls required.

## How we built it

Forge runs the comparison with your Jira permissions. For supported free-text rules, a Forge model drafts decision tables. Our engine validates them and finds the fewest examples that distinguish every pair of readings we can tell apart within the candidate set.

Through Atlassian MCP, a coding agent can answer the same cases blind, then retrieve the approved tests. Forge storage ties approval to the Jira revision. Edit the rule and Rovo and MCP stop using the old answer.

[![Forge architecture from Jira decision to test, Rovo and MCP](assets/architecture-flow.png)](docs/Architecture.md)

[Explore the Mermaid diagram and source code](docs/Architecture.md)

## Challenges we ran into

What if the first unlabeled ticket is number 51? We check up to 50 recently updated visible issues, list missing groups and withhold the recommendation when none are unlabeled.

## Accomplishments that we're proud of

- **Live Jira test.** On three control issues the original filter passed **2/3** expectations. The empty-label check passed **3/3**.
- **Second installation.** An external agent reproduced both workflows. On four synthetic carts, checking before discounts passed **2/4**. Checking after discounts passed **4/4**.

## What we learned

Two people can agree on “hide automated tests” and still build different queues. One unlabeled ticket makes the disagreement visible.

## What's next for Same Story?

Pilot with support leads. Measure time to the first missed ticket and track how often a saved example catches a regression.

<!-- Developer setup below. The Devpost version ends here. -->

## Reproduce the results

[![Public Jira test showing 28, 33 and 36 additional matches](assets/gallery/07-Queue-impact.png)](docs/Queue-evidence.md)

The [public tracker study](docs/Queue-evidence.md) measured filter visibility under an example policy. No live queues were changed. Run `node scripts/check-impact.mjs` to verify the recorded results, or add `--live` for a fresh sample. Results vary with the underlying tickets.

Try the following two checks on Jira Cloud without a second account, an external client or a Forge model call. [Step-by-step setup and Rovo prompts](docs/Judge-instructions.md)

**Queue preview.** Choose `automated` and **Keep in the queue**. On a project containing only these three issues, Jira returns **one** issue with the first clause and **two** with the second. A correct exclusion also counts as a pass in the separate saved test.

| Labels | Team expects | `labels NOT IN ("automated")` | With `OR labels IS EMPTY` |
|---|---|---|---|
| None | Keep | Drop | Keep |
| `automated` | Drop | Drop | Drop |
| `manual` | Keep | Keep | Keep |
| **Test score** | | **2/3** | **3/3** |

**Private checkout.** Use a $75 threshold and a $10 coupon. After reveal, choose **Add boundary examples**. Approve **Charge shipping** at $78 and $84, then **Free shipping** at $85 and $86. Run both checkouts. Only the last two orders still qualify after the discount. These four examples are separate from the ten-order preview.

**What was tested.** The queue and Rovo recordings use our demo project. Before the final UI changes, a separate agent-operated installation reproduced the queue and checkout paths on different data. The MCP segment illustrates a scripted handler test. The [live client steps](docs/Judge-instructions.md#optional-external-coding-agent) require admin enablement and OAuth.

## Develop and test

Use Node.js 22. Run `npm ci`, `npm test` and `npm run build`. The app entry points are in [manifest.yml](manifest.yml), Jira and Forge integration in [src](src), and Custom UI in [web](web).

Run `npm run verify:queue` to exercise 63 synthetic samples, both choices for each sample and 576 inconsistent responses. These local checks complement the live Jira test.

To deploy your own copy, register a separate app in a Forge developer space you control, then deploy and install it on your Jira test site using the Forge CLI. The shipped manifest identifies the competition app. The judge walkthrough uses the hosted release. [Forge setup](https://developer.atlassian.com/platform/forge/getting-started/)

[jira-install]: https://developer.atlassian.com/console/install/921a7aea-2de7-4c39-bf02-758bff89130c?signature=AYABeOnMaaFLb3kcPt4xXO%2FxbOQAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB2YKVmKwjG%2BFGpQxjcz6mVgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDAzeP9pzST5r7mm%2FRgIBEIA7l1WgmN%2FoOgtV%2BLOYt7aAVippcrcRPO23rYMQddyI3fOLi%2Fv4dQZAaVi0wSVHiytxOzhfcAUDwUMahXYAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgH1iZg5t7qtk7ILwF3nZCz2AAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMa9RduWvOxY%2BKJEifAgEQgDviaZhYicx2TXfI6%2FY%2FObM9a6QqW4NGK6RzOcU704nXwiIIlWRSwIgcA%2F444iMbDBi4L5%2FXfM3wDfuSbAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAbZ8zGERrBG8fAELUwd1s0EAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAy0OsxFSI4IL2qEzjUCARCAOwsqHNO81HLAJU9kCCXoTiIWyLj56PybTj5%2FhP9v77nVg2jHtmpAcUsCHDYlCh%2FygKOVUiwdYtMOu4tiAgAAAAAMAAAQAAAAAAAAAAAAAAAAAGVcVXwZ7ysRcHDPtmk16i3%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADIKx8RvFe09wuosafrmX%2FeApl3rC7LhhBuKeAuWXCRsr%2BMpi4jRD%2BvA%2B3%2F33WRIBr%2FbWuUwXsBTu6RuU%2B41D%2Fb07p0%3D&product=jira
