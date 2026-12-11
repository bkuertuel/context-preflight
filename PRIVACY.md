# Context Preflight – Privacy Policy

Last updated: 11 December 2026

Context Preflight is a Forge app for Jira Cloud. It runs entirely on Atlassian's Forge platform.

## What the app reads

When you open the app (issue panel, project page, Rovo agent or MCP tool), it reads the following Jira data **with your own
permissions**: work item fields, links, comments and change history of the work items it checks, and (for "my open work") the list of work items assigned to you from Atlassian's
Teamwork Graph. It can never see more than
you can see in Jira.

## What the app stores

Only when someone presses **Mark reviewed**: the time of the review and technical fingerprints of the findings that were
reviewed (rule name plus Jira ids of changes or comments). This is stored in Forge hosted storage inside Atlassian's cloud.

The app stores **no personal data**: no names, no e-mail addresses, no account ids, no comment or description text.

## Logs

When something fails, the app writes a technical line to Atlassian's Forge logging (for example an error code, or how many work items a lookup returned). The app developer can read these lines to fix problems. They can contain work item keys, but no work item text and no personal data. Site admins can switch off this log access at admin.atlassian.com.

## What the app does not do

- It does not send any data to servers outside Atlassian. There is no external backend.
- It does not call a language model. If you use the Rovo agent, Rovo (an Atlassian product) processes your chat under
  Atlassian's own terms.
- It does not use cookies, tracking or analytics.
- It does not change your Jira data.

## Deleting data

The review records live in the app's Forge storage for your site. Atlassian deletes this storage after the app is
uninstalled, following its Forge data retention rules.

## Contact

Questions: use the support contact shown on the app's installation page.
