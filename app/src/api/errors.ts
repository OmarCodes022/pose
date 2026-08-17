import type { TFunction } from 'i18next';
import { ApiError } from './client';

// A normalised, user-facing description of a thrown error so every screen
// renders the SAME clear message (+ retry) instead of a generic
// "Couldn't load X". `retryable` decides whether a "Try again" button shows.
export interface ErrorDescription {
  title: string;
  detail?: string;
  retryable: boolean;
}

// Maps a caught error to copy the UI can act on. The load-bearing case is
// status 0 - the ApiError sentinel client.ts throws when fetch itself
// REJECTS (device offline, DNS/connection failure) - which becomes the
// explicit "No connection" state, told apart from a server that answered
// with an HTTP error. 401/403 mean the session died (no retry); >=500 is a
// server fault (retry); other 4xx carry the server's own actionable message
// (shown verbatim), retried only for a 429 rate-limit.
export function describeError(error: unknown, t: TFunction): ErrorDescription {
  if (error instanceof ApiError) {
    if (error.status === 0) {
      return { title: t('app_err_offline_title'), detail: t('app_err_offline_detail'), retryable: true };
    }
    if (error.status === 401 || error.status === 403) {
      return { title: t('app_err_session_expired'), retryable: false };
    }
    if (error.status >= 500) {
      return { title: t('app_err_server'), retryable: true };
    }
    return { title: error.message, retryable: error.status === 429 };
  }
  return { title: t('app_err_generic'), retryable: true };
}
