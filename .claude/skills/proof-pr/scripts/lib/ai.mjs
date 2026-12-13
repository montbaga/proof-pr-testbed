import { spawnSync } from 'node:child_process';
import { existsSync, rmSync, mkdirSync } from 'node:fs';
import { dirname, resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { repoRoot } from './git.mjs';
import { loadConfig } from './config.mjs';
import { SECRET_ENV } from './run.mjs';
import { ciDefaults, defaultNotePath } from './scm.mjs';

const toolScript = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'proof-pr.mjs');
const skillFile = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'SKILL.md');

const shown = (root, p) => {
  const rel = relative(root, p);
  return !rel.startsWith('..') && !isAbsolute(rel) ? rel.replace(/\\/g, '/') : p.replace(/\\/g, '/');
};

/**
 * In a pipeline: let Claude Code write the note, following SKILL.md in CI mode.
 * Claude gets the AI key but never the GitHub or GitLab login, and may only run proof-pr and read git.
 * It writes the note file; a later step (not the AI) posts it.
 */
export function aiNote({ cwd, base, pr, env = process.env, claude = ['claude'], maxTurns, model } = {}) {
  const root = repoRoot(cwd);
  const cfg = loadConfig(root).ai ?? {};
  const ci = ciDefaults(env);
  base = base ?? ci.base;
  pr = pr ?? ci.pr;
  const tool = shown(root, toolScript);
  const notePath = defaultNotePath(root);
  rmSync(notePath, { force: true });
  mkdirSync(dirname(notePath), { recursive: true });

  const prompt = [
    `You are running inside a CI pipeline. A team member asked for a proof-pr note${pr ? ` on change ${pr}` : ''}.`,
    `Follow ${shown(root, skillFile)} in CI mode (PROOF_PR_CI=1 is set): nobody can answer questions, and you must not post.`,
    `Run the tool as: node ${tool} <command>${base ? ` --base ${base}` : ''}`,
    `Write the note to ${shown(root, notePath)}, then run check on it until it has no errors. The pipeline posts it after you finish.`,
  ].join('\n');

  const allowed = [
    'Read',
    'Glob',
    'Grep',
    'Write',
    'Edit',
    `Bash(node ${tool}:*)`,
    'Bash(git diff:*)',
    'Bash(git log:*)',
    'Bash(git show:*)',
    'Bash(git status:*)',
  ];
  const args = ['-p', prompt, '--allowedTools', allowed.join(','), '--max-turns', String(maxTurns ?? cfg.maxTurns ?? 40)];
  if (model ?? cfg.model) args.push('--model', model ?? cfg.model);

  const childEnv = { ...env, PROOF_PR_CI: '1' };
  for (const k of SECRET_ENV) delete childEnv[k];
  if (!childEnv.ANTHROPIC_API_KEY) throw new Error('The AI note is off: there is no ANTHROPIC_API_KEY.');

  const r = spawnSync(claude[0], [...claude.slice(1), ...args], {
    cwd: root,
    env: childEnv,
    stdio: 'inherit',
    timeout: 30 * 60 * 1000,
    windowsHide: true,
  });
  if (r.error?.code === 'ENOENT') throw new Error('Claude Code is not installed here. Add a step: npm install -g @anthropic-ai/claude-code');
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`Claude stopped with exit code ${r.status}.`);
  if (!existsSync(notePath)) throw new Error('Claude finished but did not write the note.');
  return { notePath };
}
