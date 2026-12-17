# Personal Content Workbench

Personal Content Workbench is a local, single-user content pipeline inside the DeepSeek Harness (DSH) desktop sidebar. It brings topics, Yuque version sync, review, publish preflight, gated site publishing, local WeChat export and manual copy, Jianshu/generic manual export, and revision tasks into one workbench for an individual author who maintains a blog and a WeChat account over time.

The workbench does not embed AI and does not publish without your confirmation. It organizes state, checks prerequisites, produces export artifacts, and prepares steps that need explicit human confirmation. Site publishing runs in the workbench only after Gate A and Gate B confirmation; WeChat paste/publish and manual-channel publishing and link backfill are completed by you in the platform backend.

## 0. What This Is / Who It Is For

This is a local content workbench for individual authors: it brings topics, writing versions, review, and publish confirmation into one sidebar panel, with content and publication records stored in a local data directory. It suits a single author maintaining a blog and a WeChat account who wants every step inspectable and no automatic external publishing.

## 1. Before You Start

- **Environment**: DSH desktop with the Personal Content Workbench plugin enabled. The interface runs inside the DSH desktop app.
- **Local data directory**: Defaults to `~/.dsh/personal-content-workbench/`, containing articles, tasks, publication records, exports, and backup snapshots. Set `PCW_DATA_DIR` to use a custom data directory.
- **Yuque read-only credential**: Put a Yuque read-only token at `~/.dsh/secrets/yuque-token`, or configure the Yuque credential in the DSH credential service. The workbench only shows "configured / not configured" and the source; it never displays credential values and provides no credential input fields.
- **Site repository and channel configuration**: The VitePress site channel needs a local repository path and site base URL in plugin configuration; Yuque, WeChat, Jianshu, and generic channels can be enabled as needed. Incomplete configuration produces blocking or warning preflight checks.
- **Publishing boundaries**: Site publishing runs after Gate A and Gate B human confirmation; WeChat and manual channels only produce local export packages, and the final publish/paste is completed in the platform's own backend.

## 2. Interface Tour

Open "内容工作台" (Personal Content Workbench) from the sidebar. The panel UI in this version is Chinese; the English names below are translations of the Chinese labels. The header shows the product title, a Chinese sync status, and a "Refresh status" button. Below are six views; a toast/notice at the bottom of the panel reports action results.

1. **Overview**: First see what needs attention—articles needing revision, blocked tasks, recent failed jobs, active jobs, and backup count; below are recent articles and recent jobs. Click an article to open details or "View publish" to open Publish Run. With no data, a three-step guide explains: import topics → link Yuque and refresh → preflight and publish.
2. **Topic Pool**: Browse titles, columns, status, angle, source material, and visual notes; click Expand details to view the full entry. With no topics, the empty state suggests importing a topic pool or creating topics through an AI conversation in DSH.
3. **Article Pipeline**: Shows articles in columns for Idea, Outline, Drafting, In Review, Ready, Publishing, Published, Needs Revision, and Archived. On wide screens it is a multi-column board; on narrow panels it switches to a status filter plus a single-column card list. Articles marked "Source updated" or "Needs revision" should be handled first.
4. **Article Detail**: The single source of truth for one article—status, Yuque doc id, links, version timeline, publication records, revision and content task board, external links, comments, and AI assist. The revision notice lists affected channels, old-to-new version changes, and revision tasks; open Publish Run to continue. Adding/deleting external links and moving task status give success feedback; deleting a link opens a confirmation dialog first.
5. **Publish Run**: Handles "one article × one channel". Choose a channel at the top; the site channel offers run preflight, preflight and attempt readiness, request publish, and publication records with Gate A / Gate B confirmation, cancel publication (with confirmation), target URL, and deploy information; Jianshu/generic channels generate a manual export package and backfill the final URL; WeChat generates an export package and opens the copy page. Preflight results are grouped into Blockers, Warnings, and Info with blockers first.
6. **Channels & Settings**: Shows channel tier (auto / draft / export / manual), capability badges, configuration field overview, Yuque credential status, and backup snapshots. Backups are read-only here; restore is done with the user commands below. This page has no write actions. This page has no write actions.
7. **WeChat Copy Page** (inside Publish Run): Appears after selecting the WeChat channel and generating an export package. The center is a phone-width (max 375 px, responsive on narrow screens) white preview canvas; the side shows image inventory and text length statistics. Buttons copy rich text or Markdown; when a short title exists you can switch between the original and short title. Paste into the WeChat backend, publish, then come back to Publish Run to backfill the final URL.

## 3. Typical Workflows

### Site article (Gate A / Gate B)

1. Import topics with content tools in a DSH conversation, or create a topic/article; link the article to a Yuque document and refresh its version.
2. Open Article Detail from the pipeline and review revision notices and versions; open Publish Run and choose "Site VitePress".
3. Run preflight (or "Preflight and attempt readiness" when appropriate) and resolve blocking items.
4. Request publish; the publication record enters Pending.
5. Click "Gate A confirm", review the action summary, target, and impact, then confirm and wait for the job; the local site repository moves through sync, review, and build.
6. Click "Gate B confirm", review the irreversible publish warning, change summary, and target URL, then confirm again and wait for the publish job.
7. Check the target URL and deploy information in the publication record; request a new publish after a fresh preflight if needed.

### WeChat article (local export + manual paste + backfill)

1. Open Publish Run from Article Detail and choose "WeChat".
2. Click "Generate WeChat export package". When ready, the copy page shows the title, formatted body, image inventory, and preflight warnings.
3. Click "Copy rich text" (or "Copy Markdown"), paste/create the article in the WeChat backend, and upload images as needed.
4. Fill the backfill form in Publish Run with the final article URL (required, http/https) and an optional note, then click "Backfill publish link"; the publication becomes "Manual done".

WeChat only supports local export and manual paste; there are no credential inputs, draft push, mass-send, or auto-publish features.

### Jianshu / generic channel (manual export + backfill)

1. Choose "Jianshu" or "Generic" in Publish Run and click "Generate manual export package".
2. Follow `copy-checklist.md` in the export directory to paste/upload manually in the platform backend.
3. Fill the final article URL and backfill; the record becomes "Manual done".

### Revision loop

1. When the Yuque source is updated or a site publication expires, the article shows "Source updated / Needs revision", with affected channels and revision tasks.
2. Move task status on the Article Detail task board (To do / In progress / Blocked / Review / Done); tasks and article state refresh on success.
3. Follow the revision notice to refresh the version, run preflight again, and request a new publish; the old publication becomes Expired.

## 4. Statuses and Notices

- **Article statuses**: Idea, Outline, Drafting, In Review, Ready, Publishing, Published, Needs Revision, Archived.
- **Publication statuses**: Pending confirmation, Draft pushed (deferred), Published, Failed, Expired, Not applicable (including cancelled pending requests), Manual done.
- **Task statuses**: To do, In progress, Blocked, Review, Done. Task types are Revision and Content.
- **Preflight gates**: Site, Export, Manual, Draft push (deferred). Passing gates show a success badge; blocking gates show a danger badge. Checks are grouped into Blockers, Warnings, and Info with blockers first. Failed preflight keeps the error summary and can be retried.
- **Channel tiers**: Auto publish, Draft, Export, Manual. WeChat always shows "Export only (draft push deferred)".
- **Short title**: The copy page stores a short title but does not replace the original by default; only switching it manually uses it in preview and copying, with a visible notice.
- **Expired / Needs revision**: When source content, publication results, and the current version disagree, an article or channel is marked Needs revision / Expired; re-run preflight and confirmation in Publish Run.
- **Result unknown**: An interrupted or indeterminate publish job shows a warning; verify the target platform state before deciding whether to retry.
- **Success and failure feedback**: Successful actions show a toast or inline success message; failures show an error summary and keep existing results and form input in place so you can retry.

## 5. Safety and Confirmation

- **Gate A / Gate B human gates**: Site publishing requires reviewing and confirming summary and impact in Gate A, then confirming the irreversible publish in Gate B. Gate B confirmation executes the publish job. The dialog shows action summary, target, impact, and summary expiry.
- **Irreversible and dangerous actions**: Cancelling a publication and deleting an external link both open a confirmation dialog; clicking cancel or close sends no request. While confirming/polling, the dialog cannot be closed with Esc or a backdrop click.
- **No automatic publishing or mass-send**: The workbench never publishes a site without Gate A and Gate B confirmation, and never pushes WeChat drafts, mass-sends, or calls WeChat APIs automatically. Site publishing runs only after both confirmations; WeChat and manual channels always use local export, manual paste, and backfill.
- **Read-only credentials**: The interface never displays or accepts credential values; Yuque credentials only show configured status and source. WeChat credential inputs, draft push, and API probes are not provided.
- **AI assist boundary**: AI assist only prepares a prompt and attempts to open a DSH session; when the host has no session capability it degrades to copying/read-only prompt display and never claims the session opened. AI cannot confirm or publish for you.
- **Backup and restore**: Up to 10 recent backup snapshots are kept. Use the user commands to export/restore (restore validates confirmation; production data operations require explicit opt-in):
  - `npm run snapshot:export -- --data-dir <dir> --out <file> [--allow-prod]`
  - `npm run snapshot:restore -- --data-dir <dir> --in <file> --yes [--allow-prod]`
  - Production data directory operations require explicit `--allow-prod`; restore also requires `--yes`. Restore creates a pre-restore snapshot first and clears unfinished running jobs and temporary confirmation tokens.

## 6. Known Limitations

- The interface runs inside DSH desktop; there is no standalone mobile app or browser extension.
- The workbench does not publish to third-party platforms for you; Jianshu, generic channels, and WeChat require manual paste/publish and backfill.
- WeChat draft box, asset upload, mass-send, and API capability are not yet available; only local export and manual copy are supported, with no WeChat credential or draft-push UI.
- Publish Run handles one article × one channel at a time; batch publishing across multiple articles or channels is not supported.
- There is no separate operations job board; sync, export, and publish job logs are viewed in publication records and related article areas.
- The panel UI in the current version is Chinese-only; plugin title, description, and this detail page are available in Chinese and English, while an English panel UI is not yet provided.
- Real site deployment depends on your local repository, build environment, and remote configuration. Preflight surfaces blockers early, but external network and platform state are governed by actual execution results.

## 7. FAQ

- **Yuque credential shows not configured**: Confirm the read-only token is at `~/.dsh/secrets/yuque-token` or configured in the DSH credential service, then refresh status. The interface never shows the credential value.
- **Refresh failed**: For a transient network/host error, the page keeps the last data and shows "Refresh failed, showing last data" with retry; if the initial load fails with no data, a full-page error with retry appears. Confirm the DSH host is running and retry.
- **Preflight keeps blocking**: Expand Blockers in preflight results and resolve missing fields, site preview, or credential issues, then rerun preflight. Blockers prevent readiness and confirmation.
- **Job did not finish or publish failed**: Expand "Job log" under the publication record to read the redacted log and error summary. Existing results and input are kept; rerun preflight or request again. For Result unknown, verify the target platform state first.
- **Cannot find export package or copy page**: Confirm you chose the right channel type in Publish Run and clicked the generate button; the copy page appears after the WeChat export completes. Exports live in the local data directory; the result card shows export directory, image count, and file list.
- **Backup or restore data**: View snapshots in Channels & Settings; use the snapshot commands above to restore, checking the target data directory and `--allow-prod` boundary before running.
