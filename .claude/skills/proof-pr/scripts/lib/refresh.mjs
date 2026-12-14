import { readFileSync, appendFileSync } from 'node:fs';
import { repoRoot, git, short, changeSet, resolveBase } from './git.mjs';
import { loadConfig, CONFIG_FILE } from './config.mjs';
import { gatherInfo } from './info.mjs';
import { prove } from './prove.mjs';
import { shots, SHOT_LINK } from './shots.mjs';
import { extractNames, verifyNames } from './check.mjs';
import { removeBlocks } from './blocks.mjs';
import { findSecrets } from './secrets.mjs';
import { MARKER } from './github.mjs';
import { detect, connect, upsert, ciDefaults } from './scm.mjs';
import { publishPictures } from './post.mjs';

export const AUTO_MARKER = '<!-- proof-pr:auto -->';

/** Is the note someone posted with /proof-pr still right for the code as it is now? */
export function noteFreshness(root, ch, noteBody) {
  if (!noteBody) return 'There is no proof-pr note here yet. Ask for one with /proof-pr.';
  const stamp = /<!-- proof-pr:commit ([0-9a-f]{40}) -->/.exec(noteBody)?.[1];
  if (stamp === ch.headSha) return `Yes. The proof-pr note was written for this exact commit (${short(stamp)}).`;
  const parts = [];
  if (!stamp) {
    parts.push('The proof-pr note does not say which commit it was written for.');
  } else {
    const count = git(root, ['rev-list', '--count', `${stamp}..${ch.headSha}`], { allowFail: true });
    const n = count.code === 0 ? Number(count.out.trim()) : null;
    parts.push(
      `The proof-pr note was written for ${short(stamp)}; ${n === null ? 'the code has changed since' : `${n} newer commit${n === 1 ? '' : 's'} since`}.`,
    );
  }
  const missing = verifyNames(root, ch, extractNames(removeBlocks(noteBody))).missing;
  if (missing.length) parts.push(`These names in it are no longer in the code: ${missing.map((m) => `\`${m}\``).join(', ')}.`);
  else parts.push('Every name in it still exists in the code.');
  parts.push('Ask for a new note with /proof-pr.');
  return parts.join(' ');
}

/**
 * For a pipeline: run the project's checks again and keep one comment up to date.
 * Never runs the AI; the note stays as it is, and this comment says if it is out of date.
 */
export async function refresh({ cwd, pr, base, api, env = process.env, post = true } = {}) {
  const root = repoRoot(cwd);
  const cfg = loadConfig(root);
  let event = null;
  if (env.GITHUB_EVENT_PATH) {
    try {
      event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
    } catch {}
  }
  const ci = ciDefaults(env);
  const prNumber = Number(pr ?? event?.pull_request?.number ?? ci.pr) || null;
  const baseRef = base ?? (event?.pull_request?.base?.ref ? `origin/${event.pull_request.base.ref}` : ci.base);
  const ch = changeSet(root, resolveBase(root, baseRef));
  const info = gatherInfo(root, { base: baseRef });

  const sections = [];
  let verdict = null;
  if (cfg.test) {
    try {
      const p = prove(root, { test: cfg.test, base: baseRef, setup: cfg.setup, link: cfg.link ?? [], timeout: cfg.timeout });
      verdict = p.verdict;
      sections.push(['Proof', p.block]);
    } catch (e) {
      sections.push(['Proof', /^No test is linked/.test(e.message) ? e.message : `Could not run the proof: ${e.message}`]);
    }
  } else {
    const hint = info.tests?.whole ? ` for example \`"test": "${info.tests.whole}"\`` : '';
    sections.push(['Proof', `No test command is set. Add "test" to \`${CONFIG_FILE}\`${hint}.`]);
  }
  for (const s of [].concat(cfg.shots ?? [])) {
    try {
      const r = await shots(root, { ...s, base: baseRef, setup: s.setup ?? cfg.setup, link: s.link ?? cfg.link ?? [] });
      sections.push(['Screenshots', r.block]);
    } catch (e) {
      sections.push(['Screenshots', `Could not take screenshots: ${e.message}`]);
    }
  }
  sections.push(['Risk', info.riskBlock]);

  const compose = (freshness) =>
    [
      '## proof-pr: latest push',
      '',
      `Checked automatically for commit \`${short(ch.headSha)}\`. This comment updates itself on every push.`,
      '',
      '### Is the note still right?',
      '',
      freshness,
      ...sections.flatMap(([t, b]) => ['', `### ${t}`, '', b]),
    ].join('\n');

  const where = detect(root, env);
  const fromFork = Boolean(ci.fork || (event?.pull_request && event.pull_request.head?.repo?.full_name !== event.repository?.full_name));
  const result = { status: 'done', verdict, body: null, url: null, reason: null };
  const summary = (text) => {
    if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${text.replace(SHOT_LINK, '(picture not uploaded)')}\n`);
  };

  let client = null;
  if (post && prNumber && where && !fromFork) client = connect(root, { env, api }).client;

  let freshness = 'Not checked (no PR found, or no login to read its comments).';
  if (client) {
    try {
      const note = (await client.comments(prNumber)).filter((c) => c.body?.startsWith(MARKER)).at(-1);
      freshness = noteFreshness(root, ch, note?.body);
    } catch (e) {
      freshness = `Could not read the comments (${e.message}).`;
    }
  }
  let body = compose(freshness);
  if (findSecrets(body).some((s) => s.level === 'error')) {
    summary('proof-pr: the comment was not posted because it contained something that looks like a secret.');
    return { ...result, status: 'blocked', reason: 'The comment contains something that looks like a secret.' };
  }
  result.body = body;

  if (!client) {
    summary(body);
    let reason = 'No PR number or login, so nothing was posted. The result is shown here instead.';
    if (fromFork) reason = 'This change comes from a fork, so the pipeline has no right to comment. The result is shown here instead.';
    return { ...result, status: 'summary-only', reason };
  }

  try {
    body = await publishPictures(client, { root, text: body, number: prNumber });
  } catch (e) {
    body = body.replace(SHOT_LINK, '(picture not uploaded)');
    body += `\n\nScreenshots could not be uploaded (${e.message}).`;
  }
  try {
    const me = await client.me();
    const r = await upsert(client, prNumber, body, { marker: AUTO_MARKER, me, commit: ch.headSha });
    summary(body);
    return { ...result, body, status: r.action, url: r.url };
  } catch (e) {
    summary(body);
    return { ...result, body, status: 'summary-only', reason: `Could not post the comment (${e.message}). The result is shown here instead.` };
  }
}
