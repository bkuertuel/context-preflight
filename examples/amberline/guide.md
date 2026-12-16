# Amberline review rulebook

This is a fictional team's handover policy for an agent recommending the next task. It is an example, not a Jira default. Use the Amberline release log from the same edition. Answer for one work item and cite its event numbers.

Each log starts with the expected event count. Each tab-separated event has a sequence number, kind and value. The source order must be complete from 1 to the expected count. Missing, additional, conflicting or unknown events make the result UNKNOWN. Do not repair or reorder the source.

SET records the current wording. The first SET creates revision 1. Each change of wording increments the revision, even if it restores an earlier value. A repeated SET with the same wording has no effect. Text is compared exactly.

REVIEW records the revision that a person saw. A review of an older revision is stale. It cannot cover a newer one. A review cannot refer to a future revision. A NOTE changes neither wording nor approval. BLOCK opens a named dependency. CLOSE resolves that dependency.

For a complete log, an open dependency takes precedence and yields STOP. Otherwise report CHECK if the latest revision lacks review and GO if it has been reviewed. GO describes this narrow test only. Do not infer permission to deploy.
