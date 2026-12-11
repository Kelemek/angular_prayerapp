import { describe, expect, it } from 'vitest';
import {
  authErrorMessage,
  mfaVerifyDataErrorMessage,
  mfaHashedTokenWasMinted,
  mfaVerifyTransportErrorMessage,
  missingMfaSessionResult,
} from './admin-auth-mfa-result';

describe('admin-auth-mfa-result', () => {
  it('uses the error message when the thrown value is an Error', () => {
    expect(authErrorMessage(new Error('boom'), 'fallback')).toBe('boom');
    expect(authErrorMessage('boom', 'fallback')).toBe('fallback');
  });

  it('asks for a new code when the MFA session keys are missing', () => {
    expect(missingMfaSessionResult()).toEqual({
      success: false,
      error: 'No MFA session found. Please request a code again.',
    });
  });

  it('maps verify transport and data errors to the existing copy', () => {
    expect(mfaVerifyTransportErrorMessage()).toBe(
      'The verification code you entered is incorrect. Please try again.'
    );
    expect(mfaVerifyDataErrorMessage('Invalid verification code')).toBe(
      'The code you entered is incorrect. Please check and try again.'
    );
    expect(mfaVerifyDataErrorMessage('expired')).toBe('Verification failed. Please try again.');
  });

  it('treats a blank hashed token as unminted and a trimmed token as minted', () => {
    expect(mfaHashedTokenWasMinted('  ')).toBe(false);
    expect(mfaHashedTokenWasMinted(null)).toBe(false);
    expect(mfaHashedTokenWasMinted('tok')).toBe(true);
  });
});
