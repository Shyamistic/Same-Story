# Test Same Story? in Jira Cloud

**[Install Same Story? on Jira Cloud][jira-install]** · [Setup steps](#install) · [Watch the demo](https://youtu.be/MiE_pyycwbE)

**Testing alone?** Install once, then pick the path that matches your site. The private checkout and queue preview run inside Jira without model calls or edits to work items and filters.

| What you have | Where to start | What to look for |
|---|---|---|
| One readable issue | [Private checkout](#one-person-one-minute-one-test) | Change your answer and the passing checkout switches. |
| A project with unlabeled work | [Live queue](#live-project-check-no-saved-changes) | Open a ticket the first filter missed. If all sampled tickets have labels, try checkout instead. |
| Two disposable issues | [Policy conflict](#reproduce-the-policy-conflict-on-your-own-site) | Compare the draft with an approval. A second account is optional. |
| Rovo and one saved approval | [Same Story Guide](#rovo-bonus-path) | Ask which case was approved and whether a test exists. Private samples stay out of Rovo. |

## Install

1. As a site administrator, open the Forge installation link supplied in the access field. The installer lists **Same-Story** by Shyam Sharma. Review the permissions, select **Get app**, choose your Jira Cloud site and install. If Jira reports the app is already installed, look for the panel on that site.
2. If the installer still says **Installing…**, check **Connected apps** in Atlassian Administration for the selected site. Once Same-Story is connected, refresh your Jira project. The project tab **Same Story decisions** may be under **More** or **1 more tab**. The issue panel **Same Story?** is under **View app actions** on a full work item. Allow account access if prompted.
3. Use a demo project and synthetic data. Jira work read supports the comparison, user read resolves reviewer names, app storage holds decisions and Jira work write allows an explicitly confirmed comment. Skip posting. No API keys, local software or external clients are needed.

If the project opens but the panel stays blank after a refresh, ask your network administrator to check access to Atlassian's Forge app host. [Atlassian's network guidance](https://support.atlassian.com/security-and-access-policies/docs/manage-your-users-third-party-apps/)

## One person, one minute, one test

1. Open **Try a sample policy in Jira · No AI credits** in the issue panel. Enter **75** for the USD threshold. Choose **Start private sample**.
2. For the $78 cart with a $10 coupon choose **Charge shipping** and **Lock answers and reveal**. The example checkout grants free shipping because it checks the original subtotal.
3. Leave **Outcome to approve** on **Charge shipping**. Choose **Compare 10 sample orders**. Four synthetic orders change outcome. Enter “Apply the coupon first.” in **Decision note** and select **Approve examples**.
4. Choose **Run both checkout implementations**. Expect **0/1 passed** before discounts and **1/1 passed** after discounts. The $10 coupon brings the cart down to $68, below the $75 threshold. Expand **View or copy fixture JSON** to inspect the test input.
5. Choose **Back to Jira story**. To challenge the result, start a new sample and approve **Free shipping** for that cart instead. The passing implementation changes.

**Optional stronger check.** Start another $75 sample. After reveal and before approving, use **Add boundary examples** or add each via **Try another scenario → Add current inputs to review**. Keep the $10 coupon. Charge shipping on $78 and $84 carts. Give free shipping on $85 and $86 carts. Approve all four and run both implementations. Expect **2/4 before discounts** and **4/4 after discounts**. The ten preview orders are a separate illustration.

Practice runs on Forge and expires after 24 hours. Stay on the page while testing. Reopening the issue returns to the real story. If a review is already in progress, start practice on another issue.

## Live project check, no saved changes

This compares only the two label clauses on the same **up to 50 most recently updated items visible to you**. A tie can hide a difference on item 51. Treat a missing group as untested.

1. In the Jira project's navigation, open **Same Story decisions** (check **More** or **1 more tab**). If necessary, expand **Test a queue rule on live Jira items**.
2. Enter one label, for example `automated`. Prefer one present on some recent items. Under **Items with no labels** choose **Keep in the queue**, then **Run in Jira**.
3. Compare the two counts. Under **Check the decision**, choose **Try leaving out unlabeled work**. The recommendation changes when the sample supports it. Both counts stay fixed because this uses the same Jira response. Open **Decision brief** to inspect the handoff. Use **Inspect** to open an example from each available group. **Run in Jira** fetches fresh data.
4. If all three items on a fresh board are unlabeled, expect 0/3 and 3/3 with both labeled groups untested. With exactly one unlabeled item, one tagged `automated` and one tagged only `manual`, expect **1/3 and 2/3 items included**. The saved test below scores correct decisions, including correct exclusions. If all items have labels, expect a tie and no recommendation for empty labels.

## Reproduce the policy conflict on your own site

For this optional path use two disposable work items in the same project. Creating items requires Jira permissions and may notify watchers. Use one issue for an approval and the other for a proposal. The pilot keys shown in the film are unnecessary.

- **Summary A** — Queue policy
- **Summary B** — Proposed queue change
- **Description for both** — Show all work items excluding those labeled automated.

Use just that sentence in each description. Open **Same Story?** on each. The recognized rule presents **Check label exclusion**, which uses no model calls. If you see **Generate cases** instead, check the exact description, punctuation and any template text before continuing.

1. On A, select **Check label exclusion**. Include the item with no labels, exclude the one with the automated label and include unrelated labels. Select **Lock answers and reveal**. Keep those choices, add a note, select **Review before approval** and then **Confirm approval**. Use a fresh project or review any existing warnings before confirming.
2. On B, repeat but exclude items with no labels. After reveal, confirm the outcome choices, type a note and expand **Check a proposed change**. Choose **Share proposal and scan**. This shares the proposed examples and note with readers of B. Leave it as a proposal.
3. In **Same Story decisions**, open **Issues in conflict**. Find A and B with opposing answers for the same empty input. If other policies exist, there can be additional matches.
4. For a saved test, open A as the owner and use **Run live Jira test**. Supply three readable issues in that same project, one without labels, one with `automated` and one with unrelated labels only. If those controls exist, expect 2/3 for the original and 3/3 with the empty-label check. The app saves this test report. It does not change the control issues.
5. Optionally, a different authorized Jira user can open A, expand **Second review** and answer all three cases. The owner cannot verify their own approval. This is a named review with visible expectations.

## Rovo bonus path

Use a Rovo-enabled site where the app's agent is available. For the shortest route, create just **A** in the previous section and complete step 1. Use the new issue key in the first prompt. The second prompt also needs B. A practice session is intentionally invisible to Rovo.

Open **Ask Same Story Guide** or select **Same Story Guide** in Rovo Chat. Replace the example keys below with your own actual keys. These are separate prompts.

- “For OPS-1, show the approved examples, the case with no labels and the available implementation evidence.”
- “Compare the policies on OPS-1 and OPS-2. Which input has different outcomes? Identify the draft and the approval.”

Expect an approved inclusion for the first empty-label case, and opposite outcomes in the comparison. The guide should identify missing evidence if you skipped the report. Verify the exact results in the panel. Rovo access and usage depend on site settings. A site without Rovo can still run the Jira checks above.

## Optional free-text round

On a separate disposable issue, try “Grant free shipping on orders of at least $75. Customers may apply a merchandise coupon.” Use **Generate cases** only if model usage is intended. It can consume up to three billable Forge model calls and depends on the installation’s daily cap. Generated cases can vary. If the cap is reached, use either no-model path above. An external MCP client and an external implementation report are optional developer workflows outside this walkthrough.

## Optional external coding agent

Skip this section for the Jira and Rovo demonstrations. It requires an authorized external MCP client and sends the selected Jira story and cases to that client. Use disposable data only.

1. A site or organization admin opens Atlassian Administration → Apps → Sites → the test site → Connected apps → Same Story? and enables its three external tools for that installation. See [Atlassian’s external client instructions](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-mcp/#connect-tools-to-third-party-ai-clients-preview).
2. Configure the client with `https://mcp.atlassian.com/forge/921a7aea-2de7-4c39-bf02-758bff89130c`. Sign in with the account starting the review, choose the installed test site and review OAuth access.
3. On a fresh issue with the label description above, start **Check label exclusion** and leave the answers unrevealed. In the client, use **Get blind acceptance cases** with that issue key. Then use **Submit acceptance predictions** with the returned key, round ID, model name and an answersJson string containing one caseId, outcome ID and reason for each case. Only one external submission is accepted before reveal.
4. In Jira, lock your own answers and compare. After approval, **Get approved acceptance examples** retrieves the current fixture. Disable external access again if it was enabled solely for this test.

To reproduce the video example, have the client exclude the unlabeled item while you include it. The other two controls should agree. After approval, retrieve the examples and check the empty case. On a disposable story only, edit its description and repeat the lookup. Expect `approved: false` until the new rule is reviewed. The video visualizes a synthetic handler test. A live external client needs the permissions and sign-in above.

[jira-install]: https://developer.atlassian.com/console/install/921a7aea-2de7-4c39-bf02-758bff89130c?signature=AYABeOnMaaFLb3kcPt4xXO%2FxbOQAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB2YKVmKwjG%2BFGpQxjcz6mVgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDAzeP9pzST5r7mm%2FRgIBEIA7l1WgmN%2FoOgtV%2BLOYt7aAVippcrcRPO23rYMQddyI3fOLi%2Fv4dQZAaVi0wSVHiytxOzhfcAUDwUMahXYAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgH1iZg5t7qtk7ILwF3nZCz2AAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMa9RduWvOxY%2BKJEifAgEQgDviaZhYicx2TXfI6%2FY%2FObM9a6QqW4NGK6RzOcU704nXwiIIlWRSwIgcA%2F444iMbDBi4L5%2FXfM3wDfuSbAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAbZ8zGERrBG8fAELUwd1s0EAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAy0OsxFSI4IL2qEzjUCARCAOwsqHNO81HLAJU9kCCXoTiIWyLj56PybTj5%2FhP9v77nVg2jHtmpAcUsCHDYlCh%2FygKOVUiwdYtMOu4tiAgAAAAAMAAAQAAAAAAAAAAAAAAAAAGVcVXwZ7ysRcHDPtmk16i3%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADIKx8RvFe09wuosafrmX%2FeApl3rC7LhhBuKeAuWXCRsr%2BMpi4jRD%2BvA%2B3%2F33WRIBr%2FbWuUwXsBTu6RuU%2B41D%2Fb07p0%3D&product=jira
