import { SAMPLES } from './seed-content.ts';
import { CodeWorld } from './world.ts';

const HOUR_MS = 3_600_000;

export interface SeedIssue {
  title: string;
  url: string;
}

export interface CodeSeed {
  people: string[];
  issues: SeedIssue[];
}

export function loginFor(name: string): string {
  return name.toLowerCase().replaceAll(' ', '-');
}

export function seedCode({ people, issues }: CodeSeed): CodeWorld {
  const world = new CodeWorld();
  const logins = people.map((name) => world.addPerson(loginFor(name), name).login);
  const repositories = ['acme/web', 'acme/api', 'acme/mobile'].map((name) => world.addRepository(name, { readers: logins }));

  issues.forEach(({ title, url }, index) => {
    const sample = SAMPLES[index % SAMPLES.length];
    const repository = repositories[index % repositories.length];
    const person = (offset: number) => logins[(index + offset) % logins.length] ?? '';
    const [author, first, second] = [sample?.isMine ? person(-index) : person(1), sample?.isMine ? person(2) : person(-index), person(3)];
    if (!sample || !repository) {
      return;
    }
    const pullRequest = world.open(repository, {
      title,
      login: author,
      body: `${sample.summary}\n\nIssue: ${url}`,
      isDraft: sample.isDraft ?? false,
      requested: sample.isDraft || sample.isMerged ? [] : [first, second].filter((login) => login !== author),
      files: sample.files,
      checks: ['build', 'lint', 'test'].map((name) => ({ name, state: name === 'test' ? sample.checks : 'SUCCESS' })),
      createdAt: secondsOf(Date.now() - (index + 1) * 7 * HOUR_MS),
    });
    if (sample.remark) {
      const { path, line, body, reply } = sample.remark;
      const thread = world.discuss(pullRequest, { path, line, side: 'RIGHT' }, second, body);
      world.reply(thread, author, reply);
    }
    if (sample.opinion && second !== author) {
      world.review(
        pullRequest,
        second,
        sample.opinion,
        sample.opinion === 'APPROVED' ? 'Works well on my machine.' : 'One thing to change, see below.',
      );
    }
    if (sample.isMerged) {
      world.close(pullRequest, 'MERGED');
    }
    pullRequest.updatedAt = secondsOf(Date.now() - (index + 1) * HOUR_MS);
  });
  return world;
}

function secondsOf(time: number): string {
  return new Date(time).toISOString().replace(/\.\d+Z$/, 'Z');
}
