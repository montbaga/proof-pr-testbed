# proof-pr

A pull request note with **real proof**. Works on **GitHub, GitLab and Azure DevOps**, with **any AI model**.

Other PR skills *say* the code works. proof-pr *shows* it.

| | Other PR skills | proof-pr |
|---|---|---|
| "It works" | The AI says so | Runs the PR's tests on the old code and on the new code, and shows both results |
| "It looks right" | A promise, or nothing | Before and after screenshots, plus a picture with red boxes around what changed (content that only moved down is not boxed) |
| Which test? | The AI guesses | Suggests the tests that the PR changed, that are named like the changed files, or that use them |
| Drawings of the change | Can name things that do not exist | Every file and code name is checked against the real code |
| Risk ("can we undo this?") | The AI grades its own work | Rules find hard-to-undo changes; the AI cannot contradict them |
| Secrets | Not checked | Keys and tokens block the post; test output is cleaned |
| Posting | Some post or overwrite your PR description by themselves | Shows a preview, posts only after you say yes, never touches the description |
| Which AI | One vendor | Any model: Claude, OpenAI, Azure OpenAI, Gemini, Mistral, Groq, OpenRouter, a company gateway, or a model on your own computer |
| Where | GitHub only | GitHub, GitLab and Azure DevOps, on your computer or in the team's pipeline |
| Explanation | One of: a why, special notes and a drawing (HumanLayer), or a drawing, evidence and merge danger (Matt Pocock) | All of them: related tickets, why, the real changed lines, how the parts fit together, special things to note, merge danger (door and blast radius) and where to start reading, each checked against the code |
| Speed | Whatever the agent does | Runs only the tests linked to the change (`"test": "auto"`): about a minute even on a 52-file pull request |

## Three ways to use it

1. **On your computer**: type `/proof-pr` in your coding agent, or run `proof-pr note` with any AI model.
2. **Automatically on every push**: the pipeline runs the tests, screenshots and risk check, and keeps one comment up to date. Free, no AI.
3. **An AI note, once per pull request**: if the project has an AI key, your AI model writes a note by itself the first time the pull request is ready for review (never on drafts, never for forks). After that, a team member asks for a new one from the pull request page. Optional: no key, no AI.

## On your computer

Needs Node 18 or newer and git. Screenshots need Node 22 or newer and Chrome or Edge. No packages.

```sh
node scripts/install-skill.mjs
```

Start a new session of your coding agent, open your project, and type `/proof-pr`. It:

1. Gets the facts: changed files, which tests to run, whether pages changed, secrets, risky changes.
2. Runs the test on the old code and on the new code (**FIXED**, **STILL PASSES**, **BROKEN**, **STILL FAILS**), and names any failing tests.
3. Takes before and after screenshots when pages change.
4. Writes a short note and checks it: no made-up names, no secrets, no edited results.
5. Shows you a preview (`post --open` shows it in your browser with the pictures), and posts only after you say yes.

No coding agent? `proof-pr note` writes the whole note with your AI model, then `proof-pr post --open` and `proof-pr post --yes`.

## Any AI model

The tool makes the facts (tests, pictures, risk rules, related tickets). The AI model only writes the explanation around them:

- **What changed**: one sentence on why, and the most important changed lines, copied from the change (long lines are cut to the part that changed).
- **How it fits together**: for bigger changes, a few lines with arrows showing how the changed parts connect.
- **Special things to note**: one to three things a reviewer must know before merging.
- **Merge danger**: the **door** (one-way: hard to undo, like a published version or changed data; two-way: a revert undoes it) and the **blast radius** (what could break, for whom). When the rules found something hard to undo, the door is one-way, whatever the AI said.
- **Where to start reading**: the one to three files to open first.

The result must pass the same checks: every file and code name must exist, every drawing line must really have changed, and nothing may call a hard-to-undo change easy to undo. If the model gets something wrong, it is told what and tries again; if it keeps getting it wrong, the tool draws the change itself. For a big pull request, the model reads the files that matter most first, and the tool tries again if the AI service has a passing problem.

**Any key works.** Put it in `PROOF_PR_AI_KEY` (a pipeline secret, or an environment variable on your computer). Nothing else is needed for keys proof-pr recognizes by their first letters:

| Service | Keys start with | Model used if you set none |
|---|---|---|
| Claude (Anthropic) | `sk-ant-` | `claude-opus-5-5` |
| Otari (US / EU) | `otk_` / `otk_v1_eu_` | `alibaba/qwen3.8-flash` |
| Google Gemini (AI Studio) | `AQ.` or `AIza` | `models/gemini-3.8-flash` |
| OpenAI | `sk-proj-`, `sk-svcacct-` (or contains `T3BlbkFJ`) | `gpt-5.5` |
| OpenRouter | `sk-or-` | `openrouter/auto` |
| Groq | `gsk_` | `openai/gpt-oss-120b` |
| xAI, Perplexity, Cerebras, NVIDIA, Fireworks, Hugging Face, Together | `xai-`, `pplx-`, `csk-`, `nvapi-`, `fw_`, `hf_`, `tgp_` | picked from the service's own model list |

Some keys have no stamp. For those, save the key under the service's usual name (`MISTRAL_API_KEY`, `DEEPSEEK_API_KEY`, `COHERE_API_KEY`), or add one word to `.proof-pr.json`: `"ai": { "service": "mistral" }`.

Anything else (a company AI gateway, Azure OpenAI, a model on your computer) takes its address:

| AI | `.proof-pr.json` |
|---|---|
| Any OpenAI-style service or company gateway | `"ai": { "url": "<its address>", "model": "<model>" }` |
| Azure OpenAI | `"ai": { "url": "https://<resource>.openai.azure.com/openai/deployments/<deployment>?api-version=2024-10-21", "model": "<deployment>", "keyHeader": "api-key" }` |
| Ollama or LM Studio on your computer | `"ai": { "service": "ollama" }` or `"ai": { "service": "lmstudio" }` (no key needed) |

**Which model.** Nobody has to know model names:

| You want | In `.proof-pr.json` | What proof-pr does |
|---|---|---|
| Fast and low-cost (the default) | nothing | Uses the model in the table above, or picks a fast, low-cost one from the service's list |
| The best quality | `"ai": { "quality": "best" }` | Asks the service which models the key can use, and picks the strongest (newest first) |
| Your own model | `"ai": { "model": "<name>" }` (and `"url"` for your own server) | Uses exactly that model, and never replaces it |

`proof-pr models` lists the models your key can use, with the fast pick and the best pick marked. The note always says which model wrote it.

**A key only goes to the service it belongs to.** proof-pr never tries a key on other services to find out where it works. If it cannot tell, it asks for the one-word `service` setting. If a service rejects the key, the error says which service the key looks like, so a key in the wrong place is easy to spot.

## For the whole team

Run this once in the project (your coding agent offers it too):

```sh
node <path>/scripts/proof-pr.mjs setup-ci --test "npm test"
# another AI model, for example:
node <path>/scripts/proof-pr.mjs setup-ci --test "npm test" --ai-provider openai --ai-model <model>
```

It finds out whether the project is on GitHub, GitLab or Azure DevOps, and writes files. It does not commit them; you look and commit:

- `.claude/skills/proof-pr/`: the skill, so **everyone who opens the project in their coding agent gets `/proof-pr`**, and the pipeline needs nothing from outside the project. (If your `.gitignore` hides `.claude/`, setup-ci tells you to add it with `git add -f`.)
- `.proof-pr.json`: settings: the test command, screenshot pages, the AI model.
- The pipeline: `.github/workflows/proof-pr.yml`, `.gitlab/proof-pr.gitlab-ci.yml`, or `.azure-pipelines/proof-pr.yml` and `.azure-pipelines/proof-pr-note.yml`.

| | GitHub | GitLab | Azure DevOps |
|---|---|---|---|
| Every push to a pull request | Checks run, one comment is updated | Same | Same |
| First AI note (with a key) | By itself, when the pull request is opened or marked ready | By itself, on the first push that is not a draft | By itself, on the first run that is not a draft |
| Ask for a new AI note | Comment `/proof-pr` | Click **Run** on the `proof-pr-note` job | Click **Queue** on the `proof-pr-note` check |
| Checks only, now | Comment `/proof-pr refresh` | Run the `proof-pr` job again | Queue the `proof-pr` check again |
| Who may ask | People with write access | Team members who may run pipelines | Team members who may queue builds |
| Login for comments | Built in | `PROOF_PR_GITLAB_TOKEN` (project access token, `api` scope) | Built in (`System.AccessToken`), after one permission (below) |
| AI key (optional) | Secret `PROOF_PR_AI_KEY` | Masked variable `PROOF_PR_AI_KEY` | Secret variable `PROOF_PR_AI_KEY` on both pipelines, or in a variable group (`setup-ci --variable-group NAME`) |

**When the AI writes by itself** is one setting in `.proof-pr.json`:

| `"ai": { "auto": ... }` | What happens |
|---|---|
| `"once"` (the default) | One note per pull request, the first time it is ready for review. Later pushes only update the free checks, and the comment says when the note is out of date. |
| `"every-push"` | A new note on every push that changes the code. Costs more. |
| `"off"` | Only when a team member asks. |

The AI step never runs the pull request's code and has no login to GitHub, GitLab or Azure DevOps. The checks step decides whether a note is due (it can read the pull request but never sees the AI key) and hands the answer on.

**GitHub:** the `/proof-pr` comment works once the workflow file is on the main branch.

**GitLab:** if your pipeline has no `test` stage, change `stage:` in `.gitlab/proof-pr.gitlab-ci.yml`. GitLab cannot start a pipeline from a comment without an extra server, so the request is a button.

**Azure DevOps:** Azure Repos starts pull request pipelines through branch policies:

1. Pipelines, New pipeline: create one from `.azure-pipelines/proof-pr.yml` and one from `.azure-pipelines/proof-pr-note.yml`.
2. Project settings, Repositories, your repository, Policies, your main branch, Build validation: add `proof-pr` with an **Automatic** trigger and `proof-pr-note` with a **Manual** trigger, both **Optional**.
3. Project settings, Repositories, Security: give "*project* Build Service" the permission **Contribute to pull requests**.

proof-pr's comment is a closed thread, so it never counts as an open review comment that would block completing the pull request.

### What the comment says

The pipeline keeps **one comment** per pull request, in two parts:

```
## AI note                         written once by your AI model, kept as it is
   Is it still right for the code?   (updated on every push)
   What changed, the changed lines, how the parts fit together,
   special things to note, merge danger, where to start reading
---
## Checks for the latest push      new on every push, free, no AI
   Proof (tests on the old and new code), screenshots, risk
```

On each push the checks part is run again: it names any failing tests, shows new screenshots and the Risk facts. The AI note is never changed by a push; the line above it says whether it still matches the code and lists names in it that no longer exist. Test results and screenshots appear once, in the checks part. A note someone posts from their own computer stays its own comment, under their name.

### Safety

- **The AI never gets the code platform login, and runs none of the pull request's code.** In the pipeline, the AI step only reuses the test results and pictures the checks step already made. A separate step that is not the AI posts the note.
- **Your tests never see any login or AI key.** They are removed before any of your code runs.
- **Strangers cannot start it.** Only team members can ask for a note, and pull requests from forks never get one by themselves (GitHub, GitLab and Azure DevOps give forks no secrets).
- **Fork code never runs with your secrets.** On GitHub, a `/proof-pr` comment on a PR from a fork is refused; automatic checks on fork PRs run without secrets, and the result goes to the job summary.
- The checkout does not keep the login in git's settings.
- GitHub: the workflow may write to the repo only when screenshots are set up, and then only to save pictures on the `proof-pr-assets` branch.

### Cost

The automatic checks are free (only pipeline minutes). An AI note costs whatever your AI provider charges for one request, each time someone asks for one. A local model costs nothing.

## Commands

Run these inside your project:

```sh
node <path>/scripts/proof-pr.mjs info
node <path>/scripts/proof-pr.mjs prove --test "npm test"
node <path>/scripts/proof-pr.mjs shots --page index.html --root site --phone
node <path>/scripts/proof-pr.mjs note                     # the whole note, written by your AI model
node <path>/scripts/proof-pr.mjs check note.md
node <path>/scripts/proof-pr.mjs post --open              # preview only, in your browser
node <path>/scripts/proof-pr.mjs post --yes               # uploads pictures, then posts
node <path>/scripts/proof-pr.mjs setup-ci                 # set up for the team (writes files only)
```

Used by the pipeline: `refresh` (checks and the automatic comment), `gate` (GitHub: who may start a run from a comment).

Useful options:

- `--base <branch>`: the branch the PR goes into (found by itself if you leave it out).
- `--link node_modules`: reuse your installed packages in both copies of the code.
- `--setup "npm ci"`: install packages fresh in both copies.
- `prove --bring <file>`: copy another file from the PR into the old code.
- `prove --no-bring-tests`: do not copy the PR's test files into the old code.
- `shots --selector "#card"`: photograph only one part of the page.
- `shots --serve "npm run dev" --port 5173 --page /`: for apps that need their own server.
- `shots --width 1440`, `--phone`, `--no-crop`.
- `note --reuse-only`: never run the project's code, only reuse results already made (what pipelines use).

## Settings file

`.proof-pr.json` at the top of your project. Everything is optional:

```json
{
  "test": "npm test",
  "setup": "npm ci",
  "link": ["node_modules"],
  "shots": [{ "page": "index.html", "root": "site", "phone": true }],
  "ai": { "provider": "openai", "url": "https://api.openai.com/v1", "model": "<model>" },
  "oneWay": [{ "path": "billing/**", "why": "moves real money" }],
  "wide": [{ "path": "shared/**", "why": "used by every app" }],
  "ignore": ["docs/**"]
}
```

Built-in risk rules already cover database migrations, SQL, CI workflow files, cloud setup files, version bumps, deleted files, package files, and code that deletes data, force-pushes, publishes, or sends email.

## Pictures

- **GitHub** has no simple way for a tool to attach a picture to a comment, so proof-pr saves pictures on a separate branch called `proof-pr-assets` and links to them at that exact commit. Your PR's branch is never touched.
- **GitLab**: uploaded to the project like a normal comment attachment.
- **Azure DevOps**: attached to the pull request itself.

If the project is public, the pictures are public too, which is why they are shown to you before posting.

## Logins on your computer

- GitHub: `GH_TOKEN`, `GITHUB_TOKEN`, the `gh` tool, then the login git saved when you last pushed.
- GitLab: `PROOF_PR_GITLAB_TOKEN`, `GITLAB_TOKEN`, then git's saved login. For your own GitLab server, set `PROOF_PR_GITLAB_URL`.
- Azure DevOps: `PROOF_PR_AZURE_TOKEN` (a personal access token with "Code: Read & write"), then git's saved login.

The token stays in memory and goes only to that platform. Before posting, proof-pr checks that the pull request is at the same commit as your code, so the proof matches what reviewers see.

## Tests

```sh
npm test
```

The screenshot tests are skipped on computers without Chrome or Edge.
