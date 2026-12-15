# 2026-12-08 recovery inventory

Source: historical December 8 discussions and the surviving August source backup. The original GitHub account/repository was deleted. The live GAS API was independently inspected on December 15: respondentBootstrap is not exposed; respondentProject, respondentSurvey, adminProject, adminResponses, and adminStats exist.

## Restored in the frontend
- Survey Monster brand, shared black/lime logo, compact desktop two-column landing and mobile layout, reduced duplicated text, 26 question types preserved.
- Coalesce identical concurrent read-only requests; preserve original retries; stable login callback and mount-local initialization.
- Support server-returned survey payload at login, if present; use it only in memory for the current login. Never save a completed questionnaire payload as a cache.
- One-request public bootstrap integration, disabled by default until a compatible GAS version is deployed.
- Answer table pagination (client-side on the current legacy API); full authorized export and editing retain all answers.
- Version check throttling; no extra request on initial page load.

## December backend recovery scope
- Public entry three API calls to one; return full survey on specified login.
- Exact project/user/answer lookup, noncontiguous batch reads, schema reads grouped in one request.
- Reduce unnecessary login writes and repeated spreadsheet reads; preserve security, audit, retry and revision checks.
- Real server pagination for answers and operations; request-scoped statistics reuse (not a persisted question cache).
- Narrow global write-lock critical section; no unsafe lock removal.
- Preserve all existing database rows, permissions, attachments, inventory and Excel exports.
- Historical 47 passing tests do not prove the last six bottlenecks were eliminated. The old report subsequently identified remaining answer scans, discontiguous reads, blocking login writes, whole-column pagination scans, staged schema reads and the shared lock.

The live Apps Script source/deployment must be retrieved using authorized Apps Script API credentials before changing it. Do not overwrite the live GAS with the August backup. The current public route is not proof of all backend capabilities. No database migration or GAS deployment has been performed in this recovery step.
