import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export class FileStore {
  readonly #directory: string;

  constructor(dataDirectory: string) {
    this.#directory = join(dataDirectory, 'files');
  }

  async write(id: string, content: Blob): Promise<void> {
    await mkdir(this.#directory, { recursive: true });
    await writeFile(join(this.#directory, id), new Uint8Array(await content.arrayBuffer()));
  }

  async read(id: string, type: string): Promise<Blob> {
    return new Blob([new Uint8Array(await readFile(join(this.#directory, id)))], { type });
  }

  async remove(ids: readonly string[]): Promise<void> {
    await Promise.all(ids.map((id) => rm(join(this.#directory, id), { force: true })));
  }
}
