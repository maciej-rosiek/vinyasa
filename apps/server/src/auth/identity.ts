import type { SignInMethodInfo } from '@vinyasa/core';

export interface Identity {
  method: string;
  subject: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

export interface PendingSignIn {
  state: string;
  codeVerifier: string;
  nonce: string;
}

export interface RedirectMethod {
  info: SignInMethodInfo;
  begin(redirectUrl: string, pending: PendingSignIn): Promise<string>;
  finish(callback: URL, redirectUrl: string, pending: PendingSignIn): Promise<Identity>;
}

export class SignInRefused extends Error {}
