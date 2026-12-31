import type { ChangedFiles, CodeUser, PullRequest, PullRequestAction, PullRequestDetails, PullRequestOptions } from '@vinyasa/core';
import { useEffect } from 'react';
import { ApiError, api } from '../replica/index.ts';
import type { PullRequestAddress } from '../replica/index.ts';
import { SharedValue, useSharedValue } from '../ui/keyed-state.ts';
import { showToast } from '../ui/toasts.tsx';
import { useCodeAccount } from './code-account.ts';
import { withAction, withViewedFile } from './projection.ts';

const FRESH_MS = 20_000;
const OPTIONS_MS = 300_000;
const SETTLING_MS = 3_000;

interface Loaded<T> {
  data: T | null;
  problem: string | null;
}

interface Entry {
  details: Resource<PullRequestDetails>;
  files: Resource<ChangedFiles>;
  options: Resource<PullRequestOptions>;
  running: number;
}

class Resource<T> {
  readonly state = new SharedValue<Loaded<T>>({ data: null, problem: null });
  readonly #read: () => Promise<T>;
  #loading: Promise<void> | null = null;
  #loadedAt = 0;
  #version = 0;

  constructor(read: () => Promise<T>) {
    this.#read = read;
  }

  load(maxAgeMs: number): Promise<void> {
    if (this.#loading === null && Date.now() - this.#loadedAt >= maxAgeMs) {
      this.#loading = this.#loadOnce().finally(() => {
        this.#loading = null;
      });
    }
    return this.#loading ?? Promise.resolve();
  }

  set(data: T): void {
    this.#version += 1;
    this.#loadedAt = Date.now();
    this.state.set({ data, problem: null });
  }

  async #loadOnce(): Promise<void> {
    const version = this.#version;
    try {
      const data = await this.#read();
      if (version === this.#version) {
        this.set(data);
      }
    } catch (error) {
      this.state.set({ data: this.state.value.data, problem: messageOf(error) });
    }
  }
}

const entries = new Map<string, Entry>();

function entryOf({ repository, number }: PullRequestAddress): Entry {
  const key = `${repository}#${number}`;
  const known = entries.get(key);
  if (known) {
    return known;
  }
  const address = { repository, number };
  const entry = {
    details: new Resource(() => api.pullRequest(address)),
    files: new Resource(() => api.changedFiles(address)),
    options: new Resource(() => api.pullRequestOptions(address)),
    running: 0,
  };
  entries.set(key, entry);
  return entry;
}

export function forgetDetails(): void {
  entries.clear();
}

export function prefetchDetails(address: PullRequestAddress): void {
  void entryOf(address).details.load(FRESH_MS);
}

export function prefetchFiles(address: PullRequestAddress): void {
  void entryOf(address).files.load(FRESH_MS);
}

export function useDetails(address: PullRequestAddress, record: PullRequest | undefined): Loaded<PullRequestDetails> {
  const entry = entryOf(address);
  const loaded = useSharedValue(entry.details.state);
  const { updatedAt, checks, review, state, headCommit } = record ?? {};
  useEffect(() => {
    const known = entry.details.state.value.data?.pullRequest;
    const isKnown =
      known !== undefined &&
      known.updatedAt === updatedAt &&
      known.checks === checks &&
      known.review === review &&
      known.state === state &&
      known.headCommit === headCommit;
    if (entry.running === 0) {
      void entry.details.load(isKnown ? FRESH_MS : 0);
    }
  }, [entry, updatedAt, checks, review, state, headCommit]);

  const isSettling = loaded.data?.obstacle === 'checking';
  useEffect(() => {
    if (isSettling) {
      const timer = setTimeout(() => void entry.details.load(0), SETTLING_MS);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [entry, isSettling, loaded]);
  return loaded;
}

export function useChangedFiles(address: PullRequestAddress, headCommit: string): Loaded<ChangedFiles> {
  const entry = entryOf(address);
  const loaded = useSharedValue(entry.files.state);
  useEffect(() => void entry.files.load(FRESH_MS), [entry]);
  useEffect(() => {
    if (headCommit !== '' && entry.files.state.value.data !== null) {
      void entry.files.load(0);
    }
  }, [entry, headCommit]);
  return loaded;
}

export function useOptions(address: PullRequestAddress, isNeeded: boolean): Loaded<PullRequestOptions> {
  const { options } = entryOf(address);
  useEffect(() => {
    if (isNeeded) {
      void options.load(OPTIONS_MS);
    }
  }, [options, isNeeded]);
  return useSharedValue(options.state);
}

export type Act = (action: PullRequestAction, failure: string) => Promise<boolean>;

export function useAct(details: PullRequestDetails): Act {
  const me = useCodeAccount() ?? { login: '', name: 'You', photo: null };
  return (action, failure) => act(details, action, failure, me);
}

async function act(details: PullRequestDetails, action: PullRequestAction, failure: string, me: CodeUser): Promise<boolean> {
  const { pullRequest } = details;
  const entry = entryOf(pullRequest);
  const before = entry.details.state.value.data ?? details;
  entry.running += 1;
  entry.details.set(withAction(before, action, { me, options: entry.options.state.value.data }));
  try {
    const answer = await api.actOnPullRequest(pullRequest, action);
    if (answer && entry.running === 1) {
      entry.details.set(answer);
    }
    return true;
  } catch (error) {
    entry.details.set(before);
    showToast({ title: failure, detail: messageOf(error) });
    return false;
  } finally {
    entry.running -= 1;
  }
}

export async function setViewed(pullRequest: PullRequest, path: string, on: boolean): Promise<void> {
  const { files } = entryOf(pullRequest);
  const change = (isViewed: boolean) => {
    const { data } = files.state.value;
    if (data) {
      files.set(withViewedFile(data, path, isViewed));
    }
  };
  change(on);
  try {
    await api.actOnPullRequest(pullRequest, { type: 'setViewed', path, on });
  } catch (error) {
    change(!on);
    showToast({ title: 'The file was not marked', detail: messageOf(error) });
  }
}

function messageOf(error: unknown): string {
  return error instanceof ApiError ? error.message : 'The server does not answer';
}
