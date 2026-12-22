# How Same Story? checks a Jira rule

The review starts with the text of a Jira issue. Only the owner can approve an example. The queue preview is a separate read-only check that can run before any approval.

```mermaid
flowchart TD
    issue("Jira issue · current revision")
    issue --> labels("Label rule<br/>Three fixed cases")
    issue --> draft("Free-text rule<br/>Forge model drafts tables")
    labels --> engine("Forge decision engine<br/>Validate rules and prepare cases")
    draft --> engine
    engine --> owner("Owner answers<br/>in Jira")
    engine --> reader("Independent prediction<br/>Simulation, model or MCP")
    owner --> review("Reveal differences<br/>Owner approves examples")
    reader --> review
    review --> store[("Forge storage<br/>Approval tied to revision")]
    store --> test("Live JQL<br/>Test label rules")
    store --> rovo("Rovo Guide<br/>Check evidence")
    store --> agent("MCP client<br/>Fetch test cases")
    classDef action fill:#163c46,stroke:#539096,color:#f1fbf9
    classDef human fill:#634527,stroke:#f3b875,color:#fff4d5
    classDef saved fill:#90f3cc,stroke:#90f3cc,color:#082c32
    class issue,labels,draft,engine,reader,test,rovo,agent action
    class owner,review human
    class store saved
```

## Follow the code

- [Label rules](../src/policy.js) use a fixed comparison between empty, excluded and other labels. [Free-text interpretation](../src/inference.js) produces data for the rule engine.
- [Case selection](../src/engine.js) finds a minimum set of examples separating the distinguishable pairs in a bounded pool. It cannot detect interpretations absent from the proposed rules.
- [Blind answers and approval](../src/round.js) keep the other reader's predictions out of the owner's initial view. The external coding agent is optional.
- [Jira and Forge handlers](../src/index.js) check the current issue revision before returning an approved fixture. Editing the summary or description makes earlier approval stale. Historical comparisons can still reference it.
- [Evidence checks](../src/evidence.js) distinguish the 50-item queue preview from a saved three-issue implementation test. A second account can review the approved outcomes separately.

[Open the rendered diagram](../assets/architecture-flow.png) · [Try the app in Jira](Judge-instructions.md) · [Inspect the public queue study](Queue-evidence.md)
