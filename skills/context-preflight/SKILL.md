---
name: context-preflight
description: Use before implementing, continuing or estimating a Jira work item - runs the Context Preflight check over MCP and tells you whether the work item is safe to work on (GO, CHECK or STOP) and why.
---

# Context Preflight before you write code

A Jira work item can change after someone started on it: the description is rewritten, the deadline moves, a blocker
appears, a question in the comments is still open. Do not implement from the ticket text alone. Run the preflight first.

## Requirements

- The Forge app "Context Preflight" is installed on the Jira site.
- A site admin has turned on the app's tools for external clients
  (Atlassian Administration → Apps → Sites → your site → Connected apps → Context Preflight).
- Your MCP client is connected to the app's remote MCP server: `https://mcp.atlassian.com/forge/<app id>`.

## Tools

| Tool | Input | Use it when |
|---|---|---|
| `preflight-issue` | `issueKey` (for example `PROJ-12`) | before you implement or continue one work item |
| `preflight-project` | `projectKey` | to find blocked or drifted work items in a project (up to 15 open items, work in progress first) |
| `preflight-my-work` | none needed | to choose what to work on next among the user's assigned work items |

All tools are read-only and run with the user's own Jira permissions.

## What to do with the verdict

- **STOP** – do not start. Tell the user what blocks the work (for example an open "is blocked by" link) and ask how
  to proceed.
- **CHECK** – read every finding. If a finding changes what you would build (description edited since work started,
  deadline moved, unanswered question), show it to the user and get a decision before you write code. Quote the
  evidence the tool returns (who, when, which work item); do not paraphrase it into something stronger.
- **GO** – proceed. Mention that the preflight was clean and when it ran.

Run the preflight again if you come back to the work item later; the context may have changed in the meantime.
