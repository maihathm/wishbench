# Changelog

All notable changes to Wishbench are recorded here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html). Before 1.0, minor versions may contain breaking changes.

## [Unreleased]

### Added
- Import citations from BibTeX, arXiv and DOI, preview duplicates, export BibTeX and search full text across files and chats.
- Add wiki links, an editor draft buffer, a trash browser and safe file uploads that never overwrite an existing file.
- Add the `wishbench` commands `demo`, `doctor`, `backup` and `restore`, with disposable demo data and archive checks.
- Add plugin pages, commands, localization, market downloads, updates, provenance and uninstall with retained data.

### Changed
- Load overview, chat, activity and memory data progressively, and refresh quota data in the background.
- Keep chat file attachments on disk and carry them through queued, branched and handed-over conversations.
- Add the dedicated `wishbench` command and safer cross-platform command and path handling.

### Fixed
- Prevent uploaded files, restored files and deleted-file recovery from overwriting an existing path.
- Keep citation imports, paper slugs, wiki links and trash operations safe for duplicates, non-Latin names and member-owned chats.
- Keep plugin updates and removals recoverable in the trash when an operation fails.

### Security
- Add two-step sign-in with one-time recovery codes, signed-in device revocation, a security log and a configuration check-up.
- Require approval of the exact reviewed plugin SHA-256 and disable a plugin when its files or permissions change.
- Restrict plugin network access to approved public destinations and require confirmation before a plugin starts an agent unless it has the explicit permission.
- Reject symlinks and hidden files in shared artifacts, expire cached ingest logins after password changes and tighten browser content policies.

### Quality of life
- **Light/dark button** next to the Wishbench name (sidebar on desktop, top bar on phone). It flips the theme at once, saves it to your settings and follows the system theme while set to Auto.
- **Chat layout**: on the Chat page the frame fits the screen and only the messages scroll, so attachments and the queue never push the input box off screen; the header keeps model and effort pickers on one row, with Hand over / Full conversation / Summarize grouped on the right (wrapped under the title on phone); the status line shows the chat's total tokens and estimated cost ("Σ 6K token · ≈$0.06", breakdown on hover).
- **Touch keyboards**: Enter adds a new line and the send button sends (Ctrl/⌘+Enter always sends); the placeholder is shorter.
- **Quota card**: agents with no local quota data fold into one line instead of one block each.
- **Activity log by day**: one collapsible group per day with a count and the last time; only the newest day loads at first, other days load when you open them (100 lines at a time). The 14 most recent days are listed, older ones on request. Search across the whole log, "Collapse all", and time-only rows inside a day.
- **Share page stays short**: revoked and expired links fold into one group; each active link has its own collapsed "Recent visits" list; the global visits card is collapsed and shows 10 rows at a time; link URLs fit on one line. **Versions** only load after you pick a file (files with an editable link come first), showing the 8 newest versions with "Show all".
- **Long lists elsewhere**: Library shows 60 papers at a time and the 10 most used tags (+N to see all); the Agent tasks board shows 20 cards per column with "Show more"; the chat list folds "Last 30 days" and "Older" (remembered per browser, always open while searching or when the open chat is inside); the research timeline shows the 5 newest days, then 10 more per click.
- **Phone layout**: log and visit rows use two lines instead of three; share link buttons move below the link; the Versions header no longer breaks the word.
- Page numbers ("p. 3/20") are translated.

### Added
- **Daily AI digest on the website**: a new schedule type, "AI digest", takes the day's items from the ai-pulse plugin and has an agent write `news/<date>.md`: 10 items in three sections (Papers · Open source · AI news), each with a short summary and comment in Vietnamese and English. Antigravity is tried first, then Claude Code and Codex; if an agent fails or breaks the format, the next one takes over. The Hub checks the digest (exact format, links only from the candidate list, no HTML or Liquid, nothing already published on an earlier day, a note for an empty section) and, when "Publish automatically" is on, marks it public, commits only `_news/` and `/news/` in site/ and pushes. Agents still never set `public` or push. The first time it publishes, it adds `future: true` to `site/_config.yml` (only if the file says nothing about `future` and has no uncommitted edits): GitHub builds in UTC, so without it a digest published before 00:00 UTC in an east-of-UTC timezone was listed on /news/ but its page was a 404.
- **File attachments in chat**: the paperclip (or paste, or drag and drop) attaches up to 4 files of 25 MB each (PDF, CSV, code, text…) next to up to 4 images. Files are stored with the chat, shown as download chips on the message, kept when you branch, queue or hand over a chat, and listed in the exported conversation. CLI agents get the file path (marked as data, not instructions); API agents get text files inline (up to 200 KB) and refuse binary ones.
- **Quota % for Claude Code and Antigravity**: Claude Code only reports its 5-hour and 7-day limits to a status line, so Wishbench ships one (`tools/claude-statusline.mjs`). Turn it on from the quota card ("Turn on quota %") or with `node tools/claude-statusline.mjs --install`; an existing status line keeps running and its output is shown. Antigravity is read from `agy usage --json` (agy 1.5.22+, signed in). Both appear as meters on the Overview and warn in Needs attention at 80%.
- **Windows installer**: `irm https://raw.githubusercontent.com/maihathm/wishbench/main/install.ps1 | iex` (native Node.js with a Startup-folder entry, or `-Docker`).
- **One-line install**: `curl -fsSL https://raw.githubusercontent.com/maihathm/wishbench/main/install.sh | bash`. Uses Docker when `docker compose` works, otherwise Node.js 22 with the systemd user services `wishbench` and `wishbench-share`; creates the workspace in `~/wishbench` without overwriting anything, starts the Hub on 127.0.0.1 and prints the one-time setup code. Options `--docker`, `--native`, `--dir`, `--port`, `--no-start`; running it again updates (`git pull --ff-only`) and restarts. No sudo.
- **Undo a single hunk**: in Agent tasks, a modified text file opens hunk by hunk, each with its own Undo. Other hunks stay; a hunk you edited after the run is refused, never overwritten. The current file goes to `.trash/agent-undo/` first.
- **Memory history**: every add, edit, approval, removal and undo is recorded outside the workspace with who did it and where it came from (a link back to the chat when the source names one). Open a diff for each change and undo it; undo is refused if the memory changed afterwards.
- **Cost and quota**: each reply shows its tokens and cost (Claude Code reports an API-equivalent cost, marked ≈; Pro/Max plans are not charged it). API connections take a price per million tokens and an optional monthly cap: at the cap the Hub stops calling that API for the rest of the month, at 80% it warns. Needs attention also warns when Codex is at 80% of its 5-hour or weekly limit, when Claude Code reports it is close to or over its limit, and when an agent recently hit a limit.
- **Schedules**: run an agent task, a plugin command (for example `ai-pulse fetch day`) or "process inbox" at a set time on chosen weekdays (Agent tasks → Schedules). Missed runs catch up once within 6 hours, a run never overlaps the previous one, and failures show in Needs attention. Stored in `~/.config/mynas-hub/routines.json`, outside the workspace, so agents cannot schedule themselves.
- **Branch and rewind a chat**: from any of your messages, Branch opens a new chat with the earlier turns (the new agent gets a summary of them) and your message ready to edit; Rewind also undoes the files the agent changed from that turn on, newest first, keeping files you edited since.
- **Comments on share links**: a password-protected link to a `.md` file can allow comments. Viewers comment beside each paragraph (plain HTML form, no script, escaped, 2000 characters, 10 per IP per 10 minutes and 100 per link per day, same-origin only). Comments land in `shares/.comments/`, show on the Share page with Resolve/Reopen, and count in Needs attention; comments on paragraphs that were edited later are listed separately.
- **Rehearse**: send a message as a rehearsal and the agent works normally, then the Hub sets its file changes aside. Review the diff per file, then Apply (only where the file is still as before the run) or Discard. Pending rehearsals sit in the Agent tasks review column.
- **First market plugin**: `ai-pulse` (AI digest from Hugging Face Trending Papers, Papers With Code, Trendshift, GitHub Trending, Hacker News and tech blogs), from [maihathm/wishbench-plugins](https://github.com/maihathm/wishbench-plugins). Unreviewed, shown as Untrusted like every market plugin.

### Changed
- Agent quota is shown as what is left ("62% left"), the way Codex and Antigravity show it, instead of what was used. A window past its reset counts as 100% left, and when one window is nearly used up the card says that it is the real limit (a weekly quota at 2% caps you even if the 5-hour window is full). Alerts read "N% left" too.
- Pages show up sooner. Overview draws as soon as its own data arrives and fills "Needs you" and agent quota when they come (showing the last values meanwhile); the Hub keeps quota numbers warm and refreshes them in the background instead of making a page wait for log parsing, and reads each agent's logs in parallel. The chat page loads the conversation, the chat list and agent status in parallel and fetches the conversation once instead of twice. Activity loads today's lines together with the list of days, and memory history is loaded with the page.
- Switching pages quickly no longer shows the previous page: a slow page (Overview waiting for quota data, for example) checks that it is still the current page before drawing.
- Undoing a memory change replaces the file atomically (the current version is copied to `.trash/` first), so the memory never briefly disappears.
- A finished agent run is saved before it stops counting as running, so a client that sees "not running" also sees the review state (fixes a flaky e2e step).
- **Windows support**: agent CLIs installed by npm (`claude.cmd`, `codex.cmd`) start without a shell; command lookup uses `PATH`/`PATHEXT` instead of `sh`; file paths with `\` or `:` inside a segment are refused (a Windows path-traversal hole); git and plugins get `SystemRoot`. CI runs a smoke test and the installers on Ubuntu, Windows and macOS (`npm run test:smoke`).
- **Docker Compose**: host ports come from `HUB_PORT`, `SHARE_PORT`, `INGEST_PORT` (defaults unchanged); variables can live in `docker/.env`; the ingest service only starts with `--profile ingest`. The Overview page now finds the share service inside the compose network (`SHARE_INTERNAL_URL`) instead of always showing it as down.
- **"PDCA + contract" plugin skill** rewritten in full: requirement questions, Responsibilities (Behavior/Before/After/Constraints), one write path, preview/apply by stable ID, batch outcomes, undo and `@data/` migrations, boundary and negative tests, CHECK as Yes/No/not verified with evidence, ACT with an Adjustment intent. The "Standard" skill also asks agents not to bend tests and to report what is unverified.
- **Faster on mobile networks**: i18n dictionaries are gzip-compressed (about 3× smaller) and static files are cached long-term with a version in the URL.

### Security
- **Hub agents never commit, push or reach the public repo**, in any mode. Their environment has no git/GitHub credentials (credential helper reset, tokens removed, empty `gh` config, no prompts, no git over SSH) and every public-repo URL is rewritten to a non-existent host. DEV mode keeps editing and tests but no longer allows `git add/commit/push`; `gh`, `git -c` and `git clone` are denied. Git hooks in `tools/git-hooks/` refuse commits and pushes from Hub agents and pushing this checkout to the public repo.

## [0.2.0] - 2026-12-09

### Quality of life
- **Chat message queue**: keep typing while an agent answers; Send becomes "Add to queue". Up to 20 queued messages per chat, saved with the chat (survive reloads and Hub restarts), editable and removable, sent one at a time after each successful run. Errors, Stop, quota and Hub restarts pause the queue (Resume / Clear bar); a handover moves the queue to the new chat, still paused.
- **Full conversation view**: read a whole chat as one document, with turn timestamps and agent/model labels, collapsed tool calls and file changes, a table of contents, search with next/previous, Copy as Markdown, Download `.md` and Print. Stays fast on long chats and fits phone screens.
- **Better Markdown in chat**: full Markdown rendering (tables, lists, headings), a Raw/MD toggle per message, a reader window with a table of contents, syntax-highlighted code blocks with copy and wrap, and an HTML viewer (sandboxed iframe) for HTML answers and files.
- **Pick agent, model and effort everywhere** AI is used (chat, tasks, handover, "Ask agent about this pipeline", plugin bridge). An empty chat can still switch agent; a chat with messages cannot.
- **Agent tasks board**: Full/Compact density, collapsible columns (remembered per browser), and an automatic layout that widens busy columns and shrinks empty ones.
- **Plugin coding skills**: choose how an agent writes a plugin (Standard, PDCA + contracts, Quick prototype), read the skill first, or customize your own copy in `skills/plugin/`.
- **Plugin market**: browse plugins pinned to exact commits and download one into Pending approval. Every market plugin is labeled **Untrusted** before and after approval, with a risk label for its permissions; nothing is enabled or updated automatically.
- `wishbench` works as an alias of the `mynas` CLI.

### Added
- GitHub Actions CI: `npm ci`, `node --check` on server and CLI scripts, the i18n dictionary check and the Playwright end-to-end suite.
- "Three core workflows" section and new roadmap items in every README.
- This changelog.

### Changed
- Demo and test data use a fictional SSM research topic instead of real research notes (`tools/research/status.example.json`, UI placeholders, e2e fixtures, `RESEARCH-SYNC.md` examples).
- READMEs, CONTRIBUTING and the security guide describe the project as experimental, built with AI-assisted development under human direction and review, with no independent security audit yet.

### Fixed
- Quick start: `git clone … && cd mynas` pointed at the wrong folder; the clone folder is `wishbench`.
- The e2e suite runs from a standalone clone (falls back to `examples/workspace` and a bundled sample artifact).
- Pages no longer throw when you navigate away while a chat or file is still loading.

## [0.1.0] - 2026-12-09

First public version.

### Added
- **Workspace as plain files**: paper library (one folder per paper with `meta.yaml`, `notes.md`, PDF and notebook photos), notes, blog drafts, file browser and Markdown editor with version history, conflict detection and `.trash/` instead of deletes.
- **Multi-agent chats**: Claude Code, Codex and Antigravity CLIs plus API models (Anthropic, any OpenAI-compatible endpoint, Ollama, LM Studio, vLLM) in one chat. Sessions resume, keep running when the browser disconnects, and can be handed over to another agent or account. Model and effort picker per chat, task and handover.
- **Agent task board with diff and undo**: every agent run is snapshotted before and after in a hidden git repo outside the workspace; review the diff per file, undo one file or the whole run, and undo refuses to overwrite later edits.
- **Built-in API agent** with five file tools (`list_dir`, `read_file`, `search`, `write_file`, `append_log`), limited write paths and no shell or network.
- **Shared memory with approval**: `memory/MEMORY.md` is an approved index every agent reads; agents only propose into `memory/_proposed/`, the owner approves in the UI, and approval records live outside the workspace.
- **Research pipelines**: dashboard for a remote pipeline that pushes `status.json`, `papers.json` and docs into `research/<name>/` (lanes, ideas, charts, questions, PDF drafts, paper–idea graph); HTTPS ingest service with scrypt-hashed accounts and push/pull scripts.
- **GPU page and quota ledger**: local GPUs and SSH hosts (utilization, VRAM, free GPUs, running jobs; read-only, fixed commands); Claude Code token use per 5-hour window and Codex rate-limit percentages, read from local logs.
- **Plugin system with sandbox**: agents write plugins into `plugins/_proposed/`, the owner reviews code and permissions; server code runs in a Node `--permission` child process and UI in a sandboxed iframe; changes after approval disable the plugin.
- **`mynas` CLI**: accent-insensitive search, papers, notes, pipeline context, rejected ideas, memory proposals, plugins, usage, GPU.
- **MCP server** with a single tool that calls the CLI, for agents without a shell.
- **Connections page**: installed agent CLIs and sign-in state, extra Claude and Codex accounts (token, `.credentials.json`, `auth.json`, bulk import), API providers with keys kept on the server.
- **Login and roles**: password login with a one-time setup code, owner and member roles, rate-limited sign-in, or Tailscale identity.
- **USER / DEV mode**: DEV lets agents work on the Wishbench code itself, turned on by the owner.
- **Share service**: token links with password, expiry, view limits, revocation, and editable links with version history and diff.
- **Docker** image and Compose file with Claude Code and Codex CLIs, example workspace, systemd and Tailscale recipes.
- **UI in 6 languages**: English, Tiếng Việt, 简体中文, 日本語, 한국어, Español; READMEs and screenshots per language.
- Appearance settings (theme, accent, density, background), command palette, activity log, mobile layout.
- Licensed under **Apache-2.0**.

[Unreleased]: https://github.com/maihathm/wishbench/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/maihathm/wishbench/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/maihathm/wishbench/releases/tag/v0.1.0
