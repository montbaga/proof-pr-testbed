# proof-pr

A Claude Code skill that writes a pull request note with **real proof**, on **GitHub and GitLab**.

Other PR skills *say* the code works. proof-pr *shows* it.

| | Other PR skills | proof-pr |
|---|---|---|
| "It works" | The AI says so | Runs the PR's tests on the old code and on the new code, and shows both results |
| "It looks right" | A promise, or nothing | Before and after screenshots, plus a picture that marks every changed pixel |
| Which test? | The AI guesses | Suggests the tests that the PR changed, that are named like the changed files, or that use them |
| Drawings of the change | Can name things that do not exist | Every file and code name is checked against the real code |
| Risk ("can we undo this?") | The AI grades its own work | Rules find hard-to-undo changes; the AI cannot contradict them |
| Secrets | Not checked | Keys and tokens block the post; test output is cleaned |
| Posting | Some post or overwrite your PR description by themselves | Shows a preview, posts only after you say yes, never touches the description |
| For the team | Each person installs it | Checks run on every push in GitHub or GitLab; anyone on the team can ask for a note from the PR page |

## Three ways to use it

1. **On your computer**: type `/proof-pr` in Claude Code.
2. **Automatically on every push**: the pipeline runs the tests, screenshots and risk check, and keeps one comment up to date. Free, no AI.
3. **On request, from the PR page**: a team member asks for a note written by Claude. Optional; needs an Anthropic API key.

## 1. On your computer

Needs Node 18 or newer and git. Screenshots need Node 22 or newer and Chrome or Edge. No packages.

```sh
node scripts/install-skill.mjs
```

Start a new Claude Code session, open your project, and type `/proof-pr`. Claude:

1. Gets the facts: changed files, which tests to run, whether pages changed, secrets, risky changes.
2. Runs the test on the old code and on the new code (**FIXED**, **STILL PASSES**, **BROKEN**, **STILL FAILS**).
3. Takes before and after screenshots when pages change, and looks at them.
4. Writes a short note and checks it: no made-up names, no secrets, no edited results.
5. Shows you a preview (`--open` shows it in your browser with the pictures), and posts only after you say yes.

## 2 and 3. For the whole team

Run this once in the project (Claude offers it too):

```sh
node <path>/scripts/proof-pr.mjs setup-ci --test "npm test"
```

It finds out whether the project is on GitHub or GitLab and writes files. It does not commit them; you look and commit:

- `.claude/skills/proof-pr/`: the skill, so **everyone who opens the project in Claude Code gets `/proof-pr`**, and the pipeline needs nothing from outside the project.
- `.proof-pr.json`: settings, such as the test command and screenshot pages.
- GitHub: `.github/workflows/proof-pr.yml`. GitLab: `.gitlab/proof-pr.gitlab-ci.yml` (and an `include` in `.gitlab-ci.yml`).

### On GitHub

| What | How |
|---|---|
| Every push to a PR | Checks run and one comment ("proof-pr: latest push") is updated |
| Ask for a Claude note | Comment `/proof-pr` on the PR |
| Checks only, now | Comment `/proof-pr refresh` |
| Who may ask | People with write access to the repo. Others are ignored. |

Settings, Secrets and variables, Actions:

- `ANTHROPIC_API_KEY` (optional): turns on Claude notes. Without it, `/proof-pr` refreshes the checks and says the AI note is off.
- Nothing else. The workflow uses GitHub's own login for the run.

The `/proof-pr` comment works once the workflow file is on the main branch.

### On GitLab

| What | How |
|---|---|
| Every push to a merge request | Checks run and one comment is updated |
| Ask for a Claude note | Click **Run** on the `proof-pr-note` job in the merge request's pipeline |
| Who may ask | Team members who may run pipelines on that branch (GitLab decides) |

GitLab cannot start a pipeline from a comment without an extra server, so on GitLab the request is a button.

Settings, CI/CD, Variables (mark both as masked):

- `PROOF_PR_GITLAB_TOKEN` (needed): a project access token with the `api` scope, so the pipeline can comment.
- `ANTHROPIC_API_KEY` (optional): turns on Claude notes.

If your pipeline has no `test` stage, change `stage:` in `.gitlab/proof-pr.gitlab-ci.yml`.

### What the automatic comment says

On each push it runs the proof (and screenshots, if set up) again, shows the Risk facts, and says whether the Claude note still matches the code. It lists names in the note that no longer exist. It never changes the note itself.

### Safety

- **Claude never gets the GitHub or GitLab login.** In the pipeline Claude only writes the note file, and may only run proof-pr and read git. A separate step that is not the AI posts it.
- **Your tests never see any login or the AI key.** They are removed before any of your code runs.
- **Strangers cannot start it.** On GitHub only people with write access can; on GitLab only team members can press Run.
- **Fork code never runs with your secrets.** A `/proof-pr` comment on a PR from a fork is refused. Automatic checks on fork PRs run without secrets, and the result goes to the job summary.
- The checkout does not keep the login in git's settings (`persist-credentials: false`).
- GitHub: the workflow may write to the repo only when screenshots are set up, and then only to save pictures on the `proof-pr-assets` branch.

### Cost

The automatic checks are free (only pipeline minutes). A Claude note costs Anthropic API usage each time someone asks for one. To limit it, set `"ai": { "maxTurns": 30 }` or a smaller `"model"` in `.proof-pr.json`.

## Commands

Run these inside your project:

```sh
node <path>/scripts/proof-pr.mjs info
node <path>/scripts/proof-pr.mjs prove --test "npm test"
node <path>/scripts/proof-pr.mjs shots --page index.html --root site --phone
node <path>/scripts/proof-pr.mjs check note.md
node <path>/scripts/proof-pr.mjs post note.md --open     # preview only, in your browser
node <path>/scripts/proof-pr.mjs post note.md --yes      # uploads pictures, then posts
node <path>/scripts/proof-pr.mjs setup-ci                # set up for the team (writes files only)
```

Used by the pipeline: `refresh` (checks and the automatic comment), `gate` (GitHub: who may start a run from a comment), `ai-note` (Claude writes the note).

Useful options:

- `--base <branch>`: the branch the PR goes into (found by itself if you leave it out).
- `--link node_modules`: reuse your installed packages in both copies.
- `--setup "npm ci"`: install packages fresh in both copies.
- `prove --bring <file>`: copy another file from the PR into the old code.
- `prove --no-bring-tests`: do not copy the PR's test files into the old code.
- `shots --selector "#card"`: photograph only one part of the page.
- `shots --serve "npm run dev" --port 5173 --page /`: for apps that need their own server.
- `shots --width 1440`, `--phone`, `--no-crop`.

## Settings file

`.proof-pr.json` at the top of your project. Everything is optional:

```json
{
  "test": "npm test",
  "setup": "npm ci",
  "link": ["node_modules"],
  "shots": [{ "page": "index.html", "root": "site", "phone": true }],
  "ai": { "maxTurns": 40, "model": "claude-sonnet-5-5" },
  "oneWay": [{ "path": "billing/**", "why": "moves real money" }],
  "wide": [{ "path": "shared/**", "why": "used by every app" }],
  "ignore": ["docs/**"]
}
```

Built-in risk rules already cover database migrations, SQL, CI workflow files, cloud setup files, version bumps, deleted files, package files, and code that deletes data, force-pushes, publishes, or sends email.

## Pictures

GitHub has no simple way for a tool to attach a picture to a comment, so proof-pr saves pictures on a separate branch called `proof-pr-assets` and links to them at that exact commit. Your PR's branch is never touched. On GitLab, pictures are uploaded to the project like a normal comment attachment. If the project is public, the pictures are public too, which is why Claude looks at them first.

## Logins on your computer

GitHub: `GH_TOKEN`, `GITHUB_TOKEN`, the `gh` tool, then the login git saved when you last pushed. GitLab: `PROOF_PR_GITLAB_TOKEN`, `GITLAB_TOKEN`, then git's saved login. For your own GitLab server, set `PROOF_PR_GITLAB_URL`. The token stays in memory and goes only to that server.

Before posting, proof-pr checks that the PR is at the same commit as your code, so the proof matches what reviewers see.

## Tests

```sh
npm test
```

The screenshot tests are skipped on computers without Chrome or Edge.
