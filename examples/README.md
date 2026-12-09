# Examples

`workspace/` is a minimal Wishbench workspace in the format the Hub, the `mynas` CLI and the agents expect: rules in `CLAUDE.md`, one sample paper, a welcome note, an empty memory index and the empty `inbox/`, `blog/_drafts/` and `plugins/` folders.

Try it from the repo root:

```bash
cp -r examples/workspace ~/wishbench && HUB_ROOT=~/wishbench node research-hub/server.js
```

Then open http://127.0.0.1:8787. The Hub creates the other folders it needs (`chats/`, `activity.log`, …) on first use.

Afterwards:

- `cd ~/wishbench && ln -sf CLAUDE.md AGENTS.md` so Codex and Antigravity read the same rules.
- For agents to follow rule 5 (`node apps/tools/fetch-file.mjs`), keep the code at `~/wishbench/apps`.
- `HUB_ROOT=~/wishbench node research-hub/bin/mynas.mjs papers` lists the sample paper from the CLI.
