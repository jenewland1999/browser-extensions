---
name: update-browser-extensions
description: Check GitHub for new releases of Jordan's browser extensions, install them locally and summarise what changed.
disable-model-invocation: true
---

# Update browser extensions

Installs new GitHub releases of the extensions in this repository into the local unpacked folders that Chrome loads, then reports what changed.

The repository is `~/Developer/jenewland1999/browser-extensions` unless the current directory is already a checkout of it. Run every command from the repository root, after `eval "$(fnm env)"; fnm use 26.15.1`.

## Steps

1. **Refresh the checkout.** If the checkout is on `main` with no local changes, run `git pull --ff-only`. Otherwise leave it as it is and mention that in the report.
2. **Install updates.** Run `node scripts/local-extensions.ts --json`. It downloads each newer release, checks it against `SHA256SUMS` and replaces the files in the same folder, so Chrome keeps the same extension and its data. Done when the command exits 0 and prints JSON. On failure, report the error message and stop.
3. **Report.** Use the JSON:
   - Extensions with status `updated` or `installed`: give the old and new version, and summarise `changes` in one or two plain sentences each, from the user's point of view. Link `release`.
   - If nothing has that status, say that every extension is up to date and list the versions in one line.
   - For each profile, mention any extension where `loaded` is false. Point the user to `node scripts/local-extensions.ts --setup` for the one-time Load unpacked steps.
4. **Load the new files.** When anything was updated, tell the user to select **Update** on `chrome://extensions` in each profile, or offer to restart Chrome. Restart only after the user agrees, with `node scripts/local-extensions.ts --restart --yes`. Chrome restores the open tabs only if its "Continue where you left off" setting is on.
