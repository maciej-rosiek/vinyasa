import type { SignInMethodInfo } from '@vinyasa/core';

export interface Identity {
  method: string;
  subject: string;
  email: string;
  emailVerified: boolean;
  refreshToken?: string | undefined;
  name: string;
}

export interface PendingSignIn {
  state: string;
  codeVerifier: string;
  nonce: string;
}

export type Recheck = { active: true; refreshToken: string } | { active: false };

export interface RedirectMethod {
  info: SignInMethodInfo;
  begin(redirectUrl: string, pending: PendingSignIn): Promise<string>;
  finish(callback: URL, redirectUrl: string, pending: PendingSignIn): Promise<Identity>;
  recheck?(refreshToken: string): Promise<Recheck>;
}

export class SignInRefused extends Error {}
