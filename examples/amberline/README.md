# Amberline · Did anyone review this revision?

A ticket says “Include shipping”. Its most recent entry records a review of revision 1. Can a coding assistant rely on it?

| Evidence | Before | After |
| --- | --- | --- |
| Events 1 and 2 | Set the wording and review revision 1 | Same |
| Events 3 and 4 | Two notes | Exclude shipping, then include it again |
| Event 5 | Build passed | Build passed |
| Event 6 | Review revision 1 | Review revision 1 |
| Final wording | Include shipping | Include shipping |
| Current revision | 1 | 3 |
| Recommendation | **GO** | **CHECK** |

The edit and the reversal matter under this team's [review policy](guide.md). A status check that compares only the current wording to the approved wording cannot distinguish these two cases. Both streams are fictional alternatives for the same ticket. In the second one, a reviewer needs to examine revision 3.

## Run locally

Use Node.js 24 and Python 3.11 or newer in this folder. The first command installs the locked dependencies from npm. The remaining steps run locally. Neither a model nor a Jira account is needed.

```sh
npm ci --ignore-scripts --no-audit --no-fund
python -B proof.py
```

The Python checks alone need no npm dependencies. Run `python -B test_review.py` to test 1,093 change histories three ways, plus malformed logs, late reviews and separate dependencies.

To reproduce both images from scratch, run `python -B proof.py --build fresh` with a new output directory. Compare the resulting pins to the checked-in pins. Expect new receipt identifiers and timestamps.

## What to verify

1. Open the two source logs, [before](before.tsv) and [after](after.tsv). Each has six numbered events. The first column fixes their order. A gap or conflicting sequence returns UNKNOWN.
2. Run the same MCP search for `amberline` in each independently mounted image. Fetch both the rulebook and the event log via `knolo_get`. The script checks the retrieved text against the sources, including the actual words of each event. No decision label is stored in the ledger.
3. [The checker](review.py) derives a decision from the event stream. A real wording change increments the revision. A stale review cannot approve a new one. An unresolved dependency takes precedence.
4. The script rechecks the saved query bundles with the official CLI. It then tries each receipt with the opposite image. Both verification and citation must reject each swap.

| Edition | Pinned image | Receipt | Knolo outputs | Independent result |
| --- | --- | --- | --- | --- |
| Before | [pin](evidence/before/pin.json) | [bundle](evidence/before/receipt.json) | [verify](evidence/before/verify.json) · [cite](evidence/before/cite.json) | [GO](evidence/before/decision.json) |
| After | [pin](evidence/after/pin.json) | [bundle](evidence/after/receipt.json) | [verify](evidence/after/verify.json) · [cite](evidence/after/cite.json) | [CHECK](evidence/after/decision.json) |

To check one edition directly after installation, run the following from this folder.

```sh
node node_modules/@knolo/cli/bin/knolo.mjs receipt verify evidence/after/receipt.json --pack evidence/after/skills.v5
node node_modules/@knolo/cli/bin/knolo.mjs receipt cite evidence/after/receipt.json --pack evidence/after/skills.v5
```

The Knolo decision `allow` concerns access to the query. A valid receipt ties a recorded query to a particular image and policy. It cannot certify the truth of an event, the quality of a review or permission to release. This example assumes a complete source log with a reliable event count, starting with a SET event. A producer that rewrites both the count and the history can hide changes. No real release should depend solely on this fixture.

## Scope and license

The pack uses the [pack sharing](https://github.com/HiveForensics-AI/knolo-core/blob/main/docs/guides/pack-share-mount.md) and [portable receipt](https://github.com/HiveForensics-AI/knolo-core/blob/main/docs/guides/receipt-bundle.md) workflows. All test inputs are synthetic. Codex implemented the example and ran the checks under human direction. It runs independently of the Forge application. Apache-2.0 applies to the Amberline example in this directory. Dependencies retain their own licenses.
