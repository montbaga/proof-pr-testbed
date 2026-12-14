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
const FILES = {
  github: ['.github/workflows/proof-pr.yml'],
  gitlab: ['.gitlab/proof-pr.gitlab-ci.yml'],
  azure: ['.azure-pipelines/proof-pr.yml', '.azure-pipelines/proof-pr-note.yml'],
};

export function githubWorkflow({ node, shots }) {
  return `${MADE_BY}
# On every push to a pull request: runs the tests on the old and the new code (and screenshots,
# if set up) and keeps one comment up to date. Free, no AI.
# A team member (write access) can comment on a pull request:
#   /proof-pr          checks, plus a note written by your AI model, if the PROOF_PR_AI_KEY secret is set
#   /proof-pr refresh  checks only
# The AI model is chosen in .proof-pr.json ("ai"). To update the tool, run setup-ci again.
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
          HAS_AI_KEY: \${{ secrets.PROOF_PR_AI_KEY != '' }}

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
      - name: Write the note with your AI model (no GitHub login, runs none of the pull request's code)
        if: needs.gate.outputs.ai == 'true'
        run: node ${TOOL} note --reuse-only --base "$BASE"
        env:
          PROOF_PR_AI_KEY: \${{ secrets.PROOF_PR_AI_KEY }}
      - name: Post the note
        if: needs.gate.outputs.ai == 'true'
        run: node ${TOOL} post --yes --if-note --pr "$PR" --base "$BASE"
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
#     - local: .gitlab/proof-pr.gitlab-ci.yml
# On every merge request push: runs the tests on the old and the new code (and screenshots, if set up)
# and keeps one comment up to date. Free, no AI.
# For a note written by your AI model, a team member clicks Run on the "proof-pr-note" job in the
# merge request's pipeline. It only works if the masked CI/CD variable PROOF_PR_AI_KEY is set.
# The AI model is chosen in .proof-pr.json ("ai").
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
    - PROOF_PR_AI_KEY= node "$PROOF_PR_TOOL" refresh
  allow_failure: true

proof-pr-note:
  extends: .proof-pr
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"
      when: manual
      allow_failure: true
  script:
    - if [ -z "$PROOF_PR_AI_KEY" ]; then echo "The AI note is off in this project. Add a masked CI/CD variable PROOF_PR_AI_KEY to turn it on."; exit 0; fi
    - PROOF_PR_AI_KEY= node "$PROOF_PR_TOOL" refresh
    - PROOF_PR_GITLAB_TOKEN= CI_JOB_TOKEN= node "$PROOF_PR_TOOL" note --reuse-only
    - PROOF_PR_AI_KEY= node "$PROOF_PR_TOOL" post --yes --if-note
`;
}

function azureSteps({ node }) {
  return `pool:
  vmImage: ubuntu-latest

steps:
  - checkout: self
    fetchDepth: 0
    persistCredentials: false
  - task: UseNode@1
    inputs:
      version: '22.x'
  - script: |
      set -e
      TARGET="\${SYSTEM_PULLREQUEST_TARGETBRANCH#refs/heads/}"
      git fetch --no-tags origin "+refs/heads/\${TARGET}:refs/remotes/origin/\${TARGET}"
      git checkout --detach "$SYSTEM_PULLREQUEST_SOURCECOMMITID"
    displayName: Get the pull request's own code
${node ? '  - script: npm ci\n    displayName: Install packages\n' : ''}  - script: node ${TOOL} refresh
    displayName: Refresh the proof-pr comment
    env:
      SYSTEM_ACCESSTOKEN: $(System.AccessToken)`;
}

export function azurePipelines({ node }) {
  const checks = `${MADE_BY}
# Checks on every pull request push: runs the tests on the old and the new code (and screenshots,
# if set up) and keeps one comment up to date. Free, no AI.
# Azure Repos starts pull request pipelines through branch policies, not "pr:" below. See the README.
trigger: none
pr: none

${azureSteps({ node })}
`;
  const note = `${MADE_BY}
# A note written by your AI model, on request: add this pipeline as a build validation policy with a
# Manual trigger, and team members click "Queue" on it in the pull request. It only works if the pipeline
# has a secret variable PROOF_PR_AI_KEY. The AI model is chosen in .proof-pr.json ("ai").
trigger: none
pr: none

${azureSteps({ node })}
  - script: |
      case "$PROOF_PR_AI_KEY" in ""|'$('*) echo "The AI note is off: add a secret variable PROOF_PR_AI_KEY to this pipeline."; exit 0;; esac
      node ${TOOL} note --reuse-only
    displayName: Write the note with your AI model (no Azure DevOps login, runs none of the pull request's code)
    env:
      PROOF_PR_AI_KEY: $(PROOF_PR_AI_KEY)
  - script: node ${TOOL} post --yes --if-note
    displayName: Post the note
    env:
      SYSTEM_ACCESSTOKEN: $(System.AccessToken)
`;
  return [checks, note];
}

function guard(file, force) {
  if (!force && existsSync(file) && !readFileSync(file, 'utf8').startsWith(MADE_BY)) {
    throw new Error(`${file} already exists and was not made by proof-pr. Nothing was changed. Use --force to replace it.`);
  }
}

/**
 * Puts proof-pr into a project for the whole team: the skill (so /proof-pr works in the coding agent for everyone),
 * settings, and the GitHub workflow, GitLab pipeline or Azure Pipelines files. Writes files only. Never commits or pushes.
 */
export function setupCi(cwd, { test, force = false, platform, aiService, aiProvider, aiModel, aiUrl, env = process.env } = {}) {
  const root = repoRoot(cwd);
  const kind = platform ?? detect(root, env)?.kind;
  if (!FILES[kind]) {
    throw new Error('Could not tell whether this project is on GitHub, GitLab or Azure DevOps. Say which: --platform github, gitlab or azure');
  }
  const written = [];
  const warnings = [];
  const next = [];

  const skillDir = join(root, SKILL_DIR);
  const skillFile = join(skillDir, 'SKILL.md');
  if (!force && existsSync(skillDir) && !/^name:\s*proof-pr\s*$/m.test(existsSync(skillFile) ? readFileSync(skillFile, 'utf8') : '')) {
    throw new Error(`${SKILL_DIR} already exists and is not proof-pr. Nothing was changed. Use --force to replace it.`);
  }
  for (const f of FILES[kind]) guard(join(root, f), force);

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
    // "auto": each pull request runs only the tests linked to its change, not the whole suite twice.
    if (runner?.whole) cfg.test = 'auto';
    else warnings.push(`No test command found. Add "test" to ${CONFIG_FILE}, or the pipeline can only report risk.`);
  }
  if (node && !cfg.link) cfg.link = ['node_modules'];
  if (aiService || aiProvider || aiModel || aiUrl) {
    cfg.ai = {
      ...cfg.ai,
      ...(aiService && { service: aiService }),
      ...(aiProvider && { provider: aiProvider }),
      ...(aiModel && { model: aiModel }),
      ...(aiUrl && { url: aiUrl }),
    };
  }
  cfg.ignore = [...new Set([...(cfg.ignore ?? []), `${SKILL_DIR}/**`])];
  writeFileSync(cfgFile, `${JSON.stringify(cfg, null, 2)}\n`);
  written.push(CONFIG_FILE);

  // 3. The pipeline.
  const shots = Boolean([].concat(cfg.shots ?? []).length);
  const contents =
    kind === 'github' ? [githubWorkflow({ node, shots })] : kind === 'gitlab' ? [gitlabPipeline({ node, shots })] : azurePipelines({ node });
  FILES[kind].forEach((f, i) => {
    mkdirSync(dirname(join(root, f)), { recursive: true });
    writeFileSync(join(root, f), contents[i]);
    written.push(f);
  });

  const ai =
    cfg.ai?.service || cfg.ai?.url || cfg.ai?.model
      ? [cfg.ai.service, cfg.ai.url, cfg.ai.model].filter(Boolean).join(', ')
      : 'any service; proof-pr tells from the key which one it is, and picks a model if none is set';
  if (kind === 'github') {
    next.push(`Optional, for AI notes: add the secret PROOF_PR_AI_KEY in Settings, Secrets and variables, Actions. Model: ${ai}.`);
    next.push('The "/proof-pr" comment only works once the workflow is on the main branch.');
  } else if (kind === 'gitlab') {
    const main = join(root, '.gitlab-ci.yml');
    if (!existsSync(main)) {
      writeFileSync(main, `include:\n  - local: ${FILES.gitlab[0]}\n`);
      written.push('.gitlab-ci.yml');
    } else if (!readFileSync(main, 'utf8').includes(FILES.gitlab[0])) {
      next.push(`Add this to your .gitlab-ci.yml:\n    include:\n      - local: ${FILES.gitlab[0]}`);
    }
    next.push('Add a masked CI/CD variable PROOF_PR_GITLAB_TOKEN: a project access token with the "api" scope (Settings, Access tokens).');
    next.push(`Optional, for AI notes: add a masked CI/CD variable PROOF_PR_AI_KEY. Model: ${ai}.`);
  } else {
    next.push('In Azure DevOps, Pipelines, New pipeline: create one pipeline from .azure-pipelines/proof-pr.yml and one from .azure-pipelines/proof-pr-note.yml.');
    next.push('Project settings, Repositories, your repository, Policies, your main branch, Build validation: add proof-pr with an Automatic trigger, and proof-pr-note with a Manual trigger. Set both to Optional so they never block merging.');
    next.push('Project settings, Repositories, Security: give "<project> Build Service" the permission "Contribute to pull requests" (so it can comment).');
    next.push(`Optional, for AI notes: in the proof-pr-note pipeline, add a secret variable PROOF_PR_AI_KEY. Model: ${ai}.`);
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
