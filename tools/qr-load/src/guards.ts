import { existsSync, readdirSync, statSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';

// 02q T-20: the start refuses a folder that holds anything and a port that is taken: the restaurant's own hub is never touched.

/** null = the folder may be used */
export function folderProblem(folder: string): string | null {
  const path = resolve(folder);
  if (existsSync(path)) {
    if (!statSync(path).isDirectory()) return `${path} is not a folder.`;
    if (readdirSync(path).length > 0) return `The folder ${path} is not empty. Choose a new one.`;
  }
  for (let up = dirname(path), last = path; up !== last; last = up, up = dirname(up)) {
    if (['config.json', 'hub.sqlite'].some((f) => existsSync(join(up, f)))) return `${path} lies inside the folder of a hub (${up}). Choose another place.`;
  }
  return null;
}

const answers = (port: number): Promise<boolean> =>
  new Promise((ok) => {
    const s = connect({ host: '127.0.0.1', port, timeout: 1000 });
    const end = (is: boolean) => (): void => {
      s.destroy();
      ok(is);
    };
    s.once('connect', end(true)).once('error', end(false)).once('timeout', end(false));
  });
const opens = (port: number, host: string): Promise<boolean> =>
  new Promise((ok) => {
    const s = createServer();
    s.once('error', () => ok(false));
    s.listen({ port, host, exclusive: true }, () => s.close(() => ok(true)));
  });

/** Both ways: Windows lets a second program open 127.0.0.1 beside one that has all addresses. */
export async function portProblem(port: number): Promise<string | null> {
  const free = !(await answers(port)) && (await opens(port, '0.0.0.0')) && (await opens(port, '127.0.0.1'));
  return free ? null : `Port ${port} is taken by another program.`;
}
