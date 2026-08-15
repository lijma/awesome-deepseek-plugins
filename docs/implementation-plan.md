# DSH Plugin Marketplace implementation plan

## 1. Research conclusions that determine the design

### DeepSeek Harness packaging

An external package becomes installable when it declares:

1. `dsh.bundle.patch` in `package.json`, pointing to a `cordis.patch.yml` that inserts the package as a plugin entry;
2. `exports["./client"]` plus `dsh.client` for a Web bundle; and
3. normal npm runtime dependencies for anything the patch inserts.

`dsh plugin --profile web add <package>` installs into the profile, then reconciles packages with a bundle manifest into the profile's composition. This is why the launch unit must be a **single published aggregate package**, not a README that asks users to edit a configuration file.

### UI extension reality

The current Web shell offers supported slots for Settings, header actions, the conversation input dock, and a footer action area. Its sidebar owns `sidebar.workspaces` and `sidebar.settings`; there is no public third-party **list** slot for a new top-level navigation item. Existing community packages use a `MutationObserver` and DOM selectors to imitate a sidebar item. That is fragile across shell changes.

**Decision:** MVP uses supported slots:

- `settings.plugins.tab`: Marketplace page with search/browse/install details;
- `sidebar.footer.action`: visible **Marketplace** button that opens a compact Marketplace browser;
- `conversation.session.header.actions` and `conversation.input.dock`: optional contextual actions/widgets.

“DeepSeek Harness Plugins” as a true left navigation item is a P1 integration that starts only after an upstream `sidebar.navigation` list slot exists. We can prototype a DOM fallback behind an explicit experimental flag, but it must not be the default or the sole path.

### Issue providers

GitHub's issue create endpoint is `POST /repos/{owner}/{repo}/issues`; it accepts title/body and requires `Issues: write` for fine-grained tokens. The endpoint can hit secondary rate limits. GitHub's `issues` webhook is available only to a GitHub App with Issues access on the subscribed repository; that cannot cover arbitrary public plugin repositories.

**Decision:** GitHub MVP uses direct user-authorised OAuth/PAT credentials stored locally through the DSH credentials capability, creates only a reviewed issue draft, then watches with conditional `GET` + ETag/backoff. GitHub App webhooks are an optional enhancement for repositories that explicitly install the app. Gitee comes behind the same provider interface, after its OAuth/API contract is verified against the current official OpenAPI documentation.

## 2. Architecture

```mermaid
flowchart LR
  UI[DSH Web client slots] --> Core[Marketplace core: schemas and policy]
  Agent[DSH model-callable tools] --> Core
  CLI[dsh-index CLI] --> Core
  Core --> Index[DSH Index Marketplace API]
  Core --> GH[GitHub adapter]
  Core --> Gitee[Gitee adapter]
  Core --> Local[(Local config, consent, watch state)]
  Index --> Moderation[DSH Index moderation queue]
  Moderation --> Public[Public reports and leaderboard]
```

### Single-source contracts

`src/core` owns request/response schemas and policy decisions. The UI, host tools, and CLI call the same services:

```text
MarketplaceClient
  .listPlugins(query, filters, cursor)
  .getSummary()
  .getPlugin(sourceId)
  .prepareInstall(sourceId, profile)
  .createIssueDraft(input)
  .submitIssue(draftId, approval)
  .watchIssue(ref)
  .submitCommunityReport(report, consent)
```

No UI code calls DSH Index, GitHub, Gitee, or `dsh plugin` directly. This keeps human and agent behavior identical and gives every write a single policy gate.

## 3. Data and trust model

### Three record states

| State | Meaning | Marketplace action |
| --- | --- | --- |
| `discovered` | Found by the GitHub topic snapshot | Browse source only |
| `installable` | Package metadata was independently resolved: registry package/version, bundle manifest, client/platform requirements, and repository link | Show exact install command and request confirmation |
| `unsupported` | No compatible package descriptor or profile is known | Explain why and link to source; never guess an install command |

DSH Index needs a dedicated Marketplace API, not access to the private snapshot JSON/R2 bucket:

```text
GET  /api/marketplace/v1/plugins?q=&tag=&cursor=
GET  /api/marketplace/v1/summary
GET  /api/marketplace/v1/plugins/:sourceId
POST /api/marketplace/v1/reports
POST /api/marketplace/v1/issues/drafts
POST /api/marketplace/v1/issues
GET  /api/marketplace/v1/issues?repository=owner/repo
```

The list API exposes only the rendered-field subset and enforces cursor caps. The summary endpoint returns the active snapshot metadata, current source total, capability counts, and observation-label counts so Agents do not paginate simply to answer “how many”. The client’s Install action writes an editable `Install plugin <repository URL>` prompt into the active Harness input; it does not claim that a discovery record is a verified package. Current write protection combines Cloudflare rate-limit bindings with a salted hash of Cloudflare's connecting IP: no raw IP is stored, score writes are limited to one per repository/month/hash, and FAQ/pitfall writes to one per repository/day/hash. D1 stores every report and shared issue reference as `pending`; public aggregates count only `published` rows. Raw snapshots and unmoderated reports remain private. Production is bound to D1 and the two rate-limit namespaces; `IP_HASH_SALT` exists only as a Worker secret.

### Privacy and consent gates

| Operation | Default | Required confirmation |
| --- | --- | --- |
| Browse public records | Read only | None |
| Install package | Preview | Exact package/profile/install command |
| Create Issue | Draft only | Title/body/attachments/redaction preview and provider account |
| Track Issue | Off after creation unless opted in | Notification preference |
| Rate after a task | Suggest only when an attributable Marketplace-managed plugin was used | Submit / later / never ask again |
| FAQ or pitfall report | Private draft | Data-sharing opt-in + redaction preview |

The agent may suggest an appropriate widget but cannot decide whether to disclose data, install software, file an issue, or publish a report.

## 4. Delivery sequence

### Milestone 0 — package and release foundation

- Establish the public npm scope `@dshindex` and CI provenance/release process.
- Build one package with `exports` for host/client, `bin: { "dsh-index": ... }`, `dsh.bundle.patch`, and `dsh.client`.
- Implement the one-line Web-profile install smoke test in a temporary `DSH_HOME`.
- Add `dsh-index doctor` to report DSH version, profile, API connectivity, package entry state, and credential availability without exposing secrets.

**Exit:** a clean machine can run the documented `dsh plugin --profile web add @dshindex/dsh-plugin-marketplace`, restart `dsh web`, and see the supported Marketplace entry point.

### Milestone 1 — discover, inspect, and prepare installation

- Ship the DSH Index Marketplace read API and typed cursor pagination/filtering.
- Add the Marketplace Settings tab and header action; add `dsh-index plugins list/show`.
- Define an install descriptor resolver that checks npm metadata and the actual `dsh.bundle.patch` before marking a source installable.
- Implement `prepareInstall`, displaying `dsh plugin --profile <profile> add <exact-spec>`; execute only after explicit approval.

**Exit:** a candidate repo is never offered as installable without a descriptor; an approved package install is attributable locally to its source record.

### Milestone 2 — issues and repair notification

- Implement the provider interface with GitHub first: repository capability check, duplicate search, draft, explicit submit, and local watch state.
- Register `marketplace_issue_draft` / `marketplace_issue_submit` host tools; their side effects use the harness approval mechanism.
- Persist only issue references, ETags, timestamps, and notification preference locally. Poll open issues with exponential backoff (for example 6h → 24h) and send a DSH notification when state/close information changes.
- Add Gitee only after current OAuth, create, and read endpoints are contract-tested.

**Exit:** no unreviewed issue is sent; closing an opted-in issue produces exactly one user-visible repair-status notification.

### Milestone 3 — ratings and community knowledge

- Attribute use only to plugins Marketplace installed or explicitly linked by the user; do not infer arbitrary tool ownership.
- At a completed/failed task boundary, the agent may request a widget. The host enforces: no more than one prompt per plugin/version/session window; opt-out; and no prompt without a concrete use or failure signal.
- Send score/FAQ/pitfall reports as private, redacted drafts; DSH Index assigns `pending`, `published`, or `rejected`.
- Show public records as attributed community reports with scope/version/time, never as DSH Index conclusions.

**Exit:** public leaderboards count only published reports and clearly distinguish score volume, report type, and observation period.

### Milestone 4 — native sidebar integration

- Propose and validate an upstream list slot such as `sidebar.navigation`.
- Keep the supported footer **Marketplace** action; replace it with a native top-level navigation item when upstream support is released.
- Do not make DOM-selector injection the default product behavior.

## 5. Test plan

- **Core:** schema, cursor, installability, consent, redaction, idempotency, and report-modulation unit tests.
- **Harness composition:** loader test proves the patch mounts the host and the declared client bundle is discovered.
- **Web client:** slot tests prove the Settings/header/dock widgets render once, dispose cleanly, and remain usable after a reload.
- **Provider contract:** mocked GitHub/Gitee create/read/disabled-issues/rate-limit/duplicate cases; tokens never enter logs or reports.
- **End-to-end:** temporary profile install, restart, search page, install preview, cancelled install, approved local fixture install, issue draft cancellation, issue submit approval, and single repair notification.

## 6. Open implementation decisions

1. Confirm the npm owner for `@dshindex` before source scaffolding and publication.
2. Define DSH Index authentication/attestation for writes before accepting any score or report.
3. Obtain or contribute the official `sidebar.navigation` extension slot; otherwise keep the navigation claim out of release copy.
4. Verify Gitee's current official OpenAPI/OAuth contract before coding its adapter; GitHub ships first.
