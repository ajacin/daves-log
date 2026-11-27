# daves-log

## Repository hygiene

- **Never clone this repository inside itself.** The working copy at the repo
  root is the only checkout. If a second tree is genuinely needed, use
  `git worktree add`, which git understands. A nested clone
  (`daves-log/daves-log/`) previously sat here for months and doubled every
  `git status` count, because the outer repo only sees it as one opaque
  untracked entry.
- Before staging, check for nested repositories:
  `find . -type d -name .git -not -path ./.git`. Anything it finds is a
  mistake; remove it rather than committing it.
- **`build/` is generated output.** `netlify.toml` runs `npm run build` and
  publishes `build/`, so the directory is rebuilt on every deploy and must not
  be committed. `.gitignore` whitelists the handful of historically tracked
  files under `build/` so they remain visible; everything else is ignored.
  Commit source, not bundles.
- **Edit scripts are scratch, not source.** Files like `final_edits.json`
  describe changes to apply; once those changes are applied and committed the
  file is spent and must not be committed. Verify against
  `git status` before assuming an edit script is still pending.
