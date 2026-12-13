import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync, cpSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { repoRoot, listFiles, gitOk } from './git.mjs';
import { CONFIG_FILE } from './config.mjs';
import { detectRunner } from './suggest.mjs';
import { detect } from './scm.mjs';

export const MADE_BY = '# Made by proof-pr setup-ci.';
export const SKILL_DIR = '.claude/skills/proof-pr';
const TOOL = `${SKILL_DIR}/scripts/proof-pr.mjs`;
const GITHUB_FILE = '.github/workflows/proof-pr.yml';
const GITLAB_FILE = '.gitlab/proof-pr.gitlab-ci.yml';

export function githubWorkflow({ node, shots }) {
  return `${MADE_BY}
# On every push to a pull request: runs the tests on the old and the new code (and screenshots,
# if set up) and keeps one comment up to date. Free, no AI.
# A team member (write access) can comment on a pull request:
#   /proof-pr          checks, plus a note written by Claude if the ANTHROPIC_API_KEY secret is set
#   /proof-pr refresh  checks only
# Settings are in .proof-pr.json. To update the tool, run setup-ci again.
name: proof-pr

on:
  pull_request:
    types: [opened, synchronize, reopened]
  issue_comment:
    types: [created]

permissions:
  contents: ${shots ? 'write   # only to save screenshots on the proof-pr-assets branch' : 'read'}
  pull-requests: write
  issues: write

concurrency:
  group: proof-pr-\${{ github.event.pull_request.number || github.event.issue.number }}
  cancel-in-progress: \${{ github.event_name == 'pull_request' }}

jobs:
  gate:
    if: github.event_name == 'pull_request' || (github.event.issue.pull_request && startsWith(github.event.comment.body, '/proof-pr'))
    runs-on: ubuntu-latest
    outputs:
      run: \${{ steps.gate.outputs.run }}
      ai: \${{ steps.gate.outputs.ai }}
      pr: \${{ steps.gate.outputs.pr }}
      sha: \${{ steps.gate.outputs.sha }}
      base: \${{ steps.gate.outputs.base }}
    steps:
      - uses: actions/checkout@v4
        with:
          persist-credentials: false
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - id: gate
        run: node ${TOOL} gate
        env:
          GH_TOKEN: \${{ secrets.GITHUB_TOKEN }}
          HAS_AI_KEY: \${{ secrets.ANTHROPIC_API_KEY != '' }}

  proof:
    needs: gate
    if: needs.gate.outputs.run == 'true'
    runs-on: ubuntu-latest
    timeout-minutes: 40
    env:
      PR: \${{ needs.gate.outputs.pr }}
      BASE: origin/\${{ needs.gate.outputs.base }}
    steps:
      - uses: actions/checkout@v4
        with:
          ref: \${{ needs.gate.outputs.sha }}
          fetch-depth: 0
          persist-credentials: false
      - uses: actions/setup-node@v4
        with:
          node-version: 22
${node ? '      - name: Install packages\n        run: npm ci\n' : ''}      - name: Refresh the checks comment
        run: node ${TOOL} refresh --pr "$PR" --base "$BASE"
        env:
          GH_TOKEN: \${{ secrets.GITHUB_TOKEN }}
      - name: Claude writes the note (no GitHub login here)
        if: needs.gate.outputs.ai == 'true'
        run: |
          npm install -g @anthropic-ai/claude-code
          node ${TOOL} ai-note --pr "$PR" --base "$BASE"
        env:
          ANTHROPIC_API_KEY: \${{ secrets.ANTHROPIC_API_KEY }}
      - name: Post the note
        if: needs.gate.outputs.ai == 'true'
        run: node ${TOOL} post --yes --pr "$PR" --base "$BASE"
        env:
          GH_TOKEN: \${{ secrets.GITHUB_TOKEN }}
`;
}

export function gitlabPipeline({ node, shots }) {
  const before = [
    '    - git fetch --no-tags origin "+refs/heads/${CI_MERGE_REQUEST_TARGET_BRANCH_NAME}:refs/remotes/origin/${CI_MERGE_REQUEST_TARGET_BRANCH_NAME}"',
  ];
  if (shots) before.push('    - apt-get update -qq && apt-get install -y -qq --no-install-recommends chromium > /dev/null');
  if (node) before.push('    - npm ci');
  return `${MADE_BY}
# Include it from .gitlab-ci.yml:
#   include:
#     - local: ${GITLAB_FILE}
# On every merge request push: runs the tests on the old and the new code (and screenshots, if set up)
# and keeps one comment up to date. Free, no AI.
# For a note written by Claude, a team member clicks Run on the "proof-pr-note" job in the merge
# request's pipeline. It only works if the masked CI/CD variable ANTHROPIC_API_KEY is set.
# Posting needs a masked CI/CD variable PROOF_PR_GITLAB_TOKEN: a project access token with the "api" scope.
# If your pipeline has no "test" stage, change "stage" below.

.proof-pr:
  image: node:22-bookworm
  stage: test
  variables:
    GIT_DEPTH: "0"
    PROOF_PR_TOOL: ${TOOL}
  before_script:
${before.join('\n')}

proof-pr:
  extends: .proof-pr
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"
  script:
    - node "$PROOF_PR_TOOL" refresh
  allow_failure: true

proof-pr-note:
  extends: .proof-pr
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"
      when: manual
      allow_failure: true
  script:
    - if [ -z "$ANTHROPIC_API_KEY" ]; then echo "The AI note is off in this project. Add a masked ANTHROPIC_API_KEY CI/CD variable to turn it on."; exit 0; fi
    - npm install -g @anthropic-ai/claude-code
    - node "$PROOF_PR_TOOL" ai-note
    - node "$PROOF_PR_TOOL" post --yes
`;
}

function guard(file, force) {
  if (!force && existsSync(file) && !readFileSync(file, 'utf8').startsWith(MADE_BY)) {
    throw new Error(`${file} already exists and was not made by proof-pr. Nothing was changed. Use --force to replace it.`);
  }
}

/**
 * Puts proof-pr into a project for the whole team: the skill (so /proof-pr works in Claude Code for everyone),
 * settings, and the GitHub workflow or the GitLab pipeline. Writes files only. Never commits or pushes.
 */
export function setupCi(cwd, { test, force = false, platform, env = process.env } = {}) {
  const root = repoRoot(cwd);
  const kind = platform ?? detect(root, env)?.kind;
  if (kind !== 'github' && kind !== 'gitlab') {
    throw new Error('Could not tell whether this project is on GitHub or GitLab. Say which: --platform github or --platform gitlab');
  }
  const written = [];
  const warnings = [];
  const next = [];

  const skillDir = join(root, SKILL_DIR);
  const workflow = join(root, kind === 'github' ? GITHUB_FILE : GITLAB_FILE);
  if (!force && existsSync(skillDir) && !/^name:\s*proof-pr\s*$/m.test(existsSync(join(skillDir, 'SKILL.md')) ? readFileSync(join(skillDir, 'SKILL.md'), 'utf8') : '')) {
    throw new Error(`${SKILL_DIR} already exists and is not proof-pr. Nothing was changed. Use --force to replace it.`);
  }
  guard(workflow, force);

  // 1. The skill and the tool, inside the project.
  const source = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
  if (resolve(source) !== resolve(skillDir)) {
    rmSync(skillDir, { recursive: true, force: true });
    mkdirSync(join(skillDir, 'scripts'), { recursive: true });
    for (const item of ['SKILL.md', 'README.md', 'templates']) {
      if (existsSync(join(source, item))) cpSync(join(source, item), join(skillDir, item), { recursive: true });
    }
    cpSync(join(source, 'scripts', 'proof-pr.mjs'), join(skillDir, 'scripts', 'proof-pr.mjs'));
    cpSync(join(source, 'scripts', 'lib'), join(skillDir, 'scripts', 'lib'), { recursive: true });
  }
  written.push(`${SKILL_DIR}/`);

  // 2. Settings.
  const cfgFile = join(root, CONFIG_FILE);
  let cfg = {};
  if (existsSync(cfgFile)) {
    try {
      cfg = JSON.parse(readFileSync(cfgFile, 'utf8'));
    } catch (e) {
      throw new Error(`${CONFIG_FILE} is not valid JSON: ${e.message}`);
    }
  }
  let node = false;
  try {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    node = Boolean(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).length);
  } catch {}
  if (test) cfg.test = test;
  if (!cfg.test) {
    const runner = detectRunner(root, listFiles(root, 'HEAD'));
    if (runner?.whole) cfg.test = runner.whole;
    else warnings.push(`No test command found. Add "test" to ${CONFIG_FILE}, or the pipeline can only report risk.`);
  }
  if (node && !cfg.link) cfg.link = ['node_modules'];
  cfg.ignore = [...new Set([...(cfg.ignore ?? []), `${SKILL_DIR}/**`])];
  writeFileSync(cfgFile, `${JSON.stringify(cfg, null, 2)}\n`);
  written.push(CONFIG_FILE);

  // 3. The pipeline.
  const shots = Boolean([].concat(cfg.shots ?? []).length);
  mkdirSync(dirname(workflow), { recursive: true });
  if (kind === 'github') {
    writeFileSync(workflow, githubWorkflow({ node, shots }));
    written.push(GITHUB_FILE);
    next.push('Optional, for notes written by Claude: add the secret ANTHROPIC_API_KEY in Settings, Secrets and variables, Actions.');
    next.push('The "/proof-pr" comment only works once the workflow is on the main branch.');
  } else {
    writeFileSync(workflow, gitlabPipeline({ node, shots }));
    written.push(GITLAB_FILE);
    const main = join(root, '.gitlab-ci.yml');
    if (!existsSync(main)) {
      writeFileSync(main, `include:\n  - local: ${GITLAB_FILE}\n`);
      written.push('.gitlab-ci.yml');
    } else if (!readFileSync(main, 'utf8').includes(GITLAB_FILE)) {
      next.push(`Add this to your .gitlab-ci.yml:\n    include:\n      - local: ${GITLAB_FILE}`);
    }
    next.push('Add a masked CI/CD variable PROOF_PR_GITLAB_TOKEN: a project access token with the "api" scope (Settings, Access tokens).');
    next.push('Optional, for notes written by Claude: add a masked CI/CD variable ANTHROPIC_API_KEY.');
  }
  // Many projects ignore .claude/ in .gitignore; then git would quietly leave proof-pr out of the commit.
  const hidden = written.filter((w) => gitOk(root, ['check-ignore', '-q', w.endsWith('/') ? `${w}SKILL.md` : w]));
  for (const h of hidden) {
    warnings.push(`Your .gitignore hides ${h}, so a normal "git add" would leave it out and the pipeline would fail.`);
  }
  next.unshift(
    hidden.length
      ? `Look at the files, then add them with "git add -f ${hidden.join(' ')}" (the -f is needed because of your .gitignore), commit and push.`
      : 'Look at the files, commit them, and push.',
  );
  return { kind, written, config: cfg, warnings, next, hidden };
}
