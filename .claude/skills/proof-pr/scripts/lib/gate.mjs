import { readFileSync, appendFileSync } from 'node:fs';
import { getToken, makeApi } from './github.mjs';

const WRITE = new Set(['admin', 'maintain', 'write']);
const TEAM = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);

/**
 * GitHub only: decide whether this run should go ahead, and what happens about the AI note (output "note"):
 * - A push to a PR, or a PR marked ready for review: checks, and the AI note by the "ai": { "auto" } setting
 *   ("auto": the checks step decides, for example once per PR, never on drafts). GitHub gives forks no secrets.
 * - A "/proof-pr" comment on a PR by someone with write access: checks, plus a new AI note if the repo has a key ("request").
 * - "/proof-pr refresh": checks only ("skip").
 * - Anyone else, or a PR from a fork: nothing runs from a comment (a fork's code must never run with this repo's secrets).
 * Writes run, ai, note, pr, sha and base for the next job.
 */
export async function gate({ env = process.env, api } = {}) {
  const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
  const output = (o) => {
    if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `${Object.entries(o).map(([k, v]) => `${k}=${v}`).join('\n')}\n`);
    return o;
  };
  const hasAi = env.HAS_AI_KEY === 'true';
  if (event.pull_request) {
    return output({
      run: 'true',
      ai: 'false', // "a team member asked for a note"; older workflows only look at this
      note: hasAi ? 'auto' : 'skip',
      pr: event.pull_request.number,
      sha: event.pull_request.head.sha,
      base: event.pull_request.base.ref,
      why: event.action === 'ready_for_review' ? 'the pull request was marked ready for review' : 'a push to the pull request',
    });
  }

  const words = String(event.comment?.body ?? '').trim().split(/\s+/);
  if (!event.issue?.pull_request || words[0] !== '/proof-pr') return output({ run: 'false', why: 'not a /proof-pr comment on a pull request' });

  const [owner, repo] = String(env.GITHUB_REPOSITORY ?? event.repository?.full_name ?? '').split('/');
  if (!api) {
    const login = getToken(process.cwd());
    if (!login) throw new Error('No GitHub login. The workflow must pass GH_TOKEN.');
    api = makeApi(login.token);
  }
  const r = `/repos/${owner}/${repo}`;
  const who = event.comment.user?.login;

  let allowed;
  try {
    const p = await api('GET', `${r}/collaborators/${encodeURIComponent(who)}/permission`);
    allowed = WRITE.has(p.permission) || WRITE.has(p.role_name);
  } catch {
    allowed = TEAM.has(event.comment.author_association);
  }
  if (!allowed) return output({ run: 'false', why: `${who} does not have write access` });

  const number = event.issue.number;
  try {
    await api('POST', `${r}/issues/comments/${event.comment.id}/reactions`, { content: 'eyes' });
  } catch {}
  const reply = (body) => api('POST', `${r}/issues/${number}/comments`, { body }).catch(() => {});

  const pr = await api('GET', `${r}/pulls/${number}`);
  if (pr.head?.repo?.full_name !== `${owner}/${repo}`) {
    await reply(
      'proof-pr does not run on pull requests from forks when started by a comment: the fork\'s code would run with this repo\'s secrets. The automatic checks still run on each push.',
    );
    return output({ run: 'false', why: 'the pull request comes from a fork' });
  }

  const wantsAi = words[1] !== 'refresh';
  if (wantsAi && !hasAi) {
    await reply(
      'The AI note is turned off in this repo (there is no `PROOF_PR_AI_KEY` secret), so only the checks are refreshed. To turn it on, add that secret in Settings, Secrets and variables, Actions, and choose your AI model in `.proof-pr.json`.',
    );
  }
  return output({
    run: 'true',
    ai: String(wantsAi && hasAi),
    note: wantsAi && hasAi ? 'request' : 'skip',
    pr: number,
    sha: pr.head.sha,
    base: pr.base.ref,
    why: `a /proof-pr comment by ${who}`,
  });
}
