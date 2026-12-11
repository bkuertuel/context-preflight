# Context Preflight

A Forge app for Jira. Before a person or an AI agent works on a Jira work item, Context Preflight checks everything
around it – blockers, open questions, what changed since work started – and answers **GO**, **CHECK** or **STOP**, with
evidence for every finding (who changed what, and when).

Built for [Codegeist 2026](https://codegeist2026.devpost.com/) ("Build with context"), category *Apps for Software Teams*.

## Why

A work item is never just its own fields. A blocker in another team, a question nobody answered, a description that was
rewritten after development started, a deadline that moved: people miss these, and AI coding agents never notice them
at all. An agent that implements yesterday's version of a ticket is fast, confident and wrong.

## What you get

| Where | What |
|---|---|
| Issue panel | Verdict, findings, **Re-check**, **Mark reviewed** (sets a new baseline; STOP findings cannot be hidden) |
| Project page (project → More → Context Preflight) | Open work items, worst first; work in progress is checked first |
| Rovo agent "Preflight Navigator" | "Is this safe to continue?", "Which items are blocked or drifted?", "What can I safely work on next?" |
| MCP server (`rovo:mcp`) | Three read-only tools – `preflight-issue`, `preflight-project`, `preflight-my-work` – for Rovo Studio agents and external AI clients |

No setup: the baseline ("since when do we care?") is reconstructed from the change history – the moment work started,
or the sprint start, or the last review.

## How it works

- `src/core` – a pure rule engine (15 rules) over a normalised model of the work item, its history, comments, links,
  subtasks and parent. No Forge imports; covered by 32 unit tests.
- `src/jira/loader.js` – loads the data through an injected HTTP client. Keys coming from agents are validated first.
- `src/forge/platform.js` – the only Forge-specific code: Jira requests **as the user** (`asUser`), Forge key-value
  storage for reviews, and the Teamwork Graph lookup for "my open work" (curated query
  `atlassianUserAssignedJiraWorkItems`, with a Jira search as fallback).
- `src/frontend` – UI Kit issue panel and project page.
- `manifest.yml` – modules: `jira:issuePanel`, `jira:projectPage`, `rovo:agent`, three `action`s, `rovo:mcp`.

The app makes **no language-model calls** and sends nothing outside Atlassian. It stores only the time of a review and
technical fingerprints of the reviewed findings – no names, no account ids, no text. See [PRIVACY.md](PRIVACY.md).

## Run the checks

```
npm install
npm test                 # 32 unit tests, Node's built-in runner
npm run check:ui         # bundles the UI Kit front ends
npm run check:manifest   # manifest checks incl. the official @forge/manifest validator
```

Deploy with the Forge CLI (`forge register`, `forge deploy`, `forge install`). Testing steps for judges:
[docs/TESTING.md](docs/TESTING.md).

## For coding agents

[skills/context-preflight/SKILL.md](skills/context-preflight/SKILL.md) is a small skill file you can add to a
third-party coding agent: it tells the agent to run the preflight over MCP before it implements a Jira work item.

## What was tested, and what was not

Tested on a real Jira site (Forge demo site with Rovo, a project with 33,000 work items): issue panel, project page,
Rovo agent with all three actions, a Rovo Studio agent using the three MCP tools, the Teamwork Graph lookup
(confirmed in the production log). **Not tested:** calling the MCP tools from an external AI client (Preview feature).

## Built with AI coding agents

This app was designed, written and tested by AI coding agents (Claude Code), directed by one person.
The decision log (in German) is in [docs/WORKLOG.de.md](docs/WORKLOG.de.md).

## License

MIT
