# Same Story? for Jira

**One filter kept 1 of 50 Jira issues. Another kept 49. Which queue did the team agree to work?**

Same Story? helps operations teams find the work a rule would drop, agree on the exception and test the decision inside Jira. Support and Finance can then ask Rovo what was approved and what has been tested.

[Jira installation link](docs/Jira-install-link.txt) · [Judge walkthrough](docs/Judge-instructions.md) · [Privacy policy](https://same-story-jira-privacy.seasonaljam256.chatgpt.site/)

## Find work the queue would miss

[![Live Jira recording showing the same sample returning 1 and 49 items](assets/gifs/jira-queue.gif)](assets/gifs/jira-queue.gif)

Our pilot team wanted to exclude automated tests. The original label clause also dropped unlabeled work. Adding the empty-label check changed **48 of 50 results** on that sample. Jira users have reported this problem in their own queues. [Atlassian Community example](https://community.atlassian.com/forums/discussion/1220794/jql-excluding-label-while-keeping-empty-label-issues-in-filter-query)

Open a changed issue, then flip the intended policy against the same snapshot. The preview covers up to **50 recently updated items you can see**. It reports missing label groups so a tie cannot certify the full queue. On three separate Jira controls, the original clause passed **2/3** and the grouped clause passed **3/3** against the approved outcomes.

## Give Rovo an answer it can substantiate

[![Live Same Story Guide recording with an approved Finance example and an uncovered case](assets/gifs/rovo-guide.gif)](assets/gifs/rovo-guide.gif)

In our Finance pilot, an accepted invitation counted before first sign-in. Rovo found the approved example. When asked about revoked access, it flagged the missing approval and reported that implementation was unverified. That gives a support lead a specific question to take back to Finance.

## From disagreement to a test

The owner and a second reader answer concrete cases before reveal. A Jira dashboard surfaces conflicting proposals. The owner approves the outcomes for that story revision. A second Jira account can review them, and Jira or an implementation fixture can check the result.

Jira Planner helps teams draft requirements and acceptance criteria. Same Story? takes an existing rule, finds a case where the readings split and carries the chosen outcome into a test and a Rovo answer. [Jira Planner overview](https://www.atlassian.com/blog/jira/introducing-jira-planner)

[![Forge architecture from Jira context through approved examples to Jira, Rovo and MCP](assets/gallery/06-Architecture.png)](assets/gallery/06-Architecture.png)

**Built on Forge.** Custom UI runs inside Jira. Jira evaluates both clauses against the same issue IDs using the viewer’s permissions. For supported free text, Forge LLMs propose decision tables. Deterministic code validates them and finds a minimum set of examples within the candidate pool. Forge storage ties the approval to the current revision. Same Story Guide reads approved evidence, and three Atlassian MCP tools let authorized coding agents predict before reveal and retrieve approved fixtures afterward.

## Try it on your site

1. Install on Jira Cloud as a site admin. Open **Same Story decisions** under the project’s **More** menu if Jira hides the tab.
2. Compare a queue rule or open **Same Story?** on a work item and run private checkout practice. Both paths run without model calls.
3. Try a $75 threshold and a $10 coupon. On a separate Jira site, an external agent ran four approved synthetic cases. The before-discount function passed **2/4** and the after-discount function passed **4/4**. The demo counts measure the cases shown.

**Codegeist 2026 · Apps for Business Teams · Best Agents (Rovo)**

<!-- Developer setup below. The Devpost version ends here. -->

## Develop and test

Use Node.js 22. Run `npm ci`, `npm test` and `npm run build`. The app entry points are in [manifest.yml](manifest.yml), Jira and Forge integration in [src](src), and Custom UI in [web](web).

To deploy your own copy, register a separate app in a Forge developer space you control, then deploy and install it on your Jira test site using the Forge CLI. The shipped manifest identifies the competition app. The judge walkthrough uses the hosted release. [Forge setup](https://developer.atlassian.com/platform/forge/getting-started/)
