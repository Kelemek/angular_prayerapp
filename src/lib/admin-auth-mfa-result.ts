export function authErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

export function missingMfaSessionResult(): { success: false; error: string } {
  return {
    success: false,
    error: 'No MFA session found. Please request a code again.',
  };
}

export function mfaVerifyTransportErrorMessage(): string {
  return 'The verification code you entered is incorrect. Please try again.';
}

export function mfaVerifyDataErrorMessage(dataError: unknown): string {
  let errorMessage = 'Verification failed. Please try again.';
  if (dataError === 'Invalid verification code') {
    errorMessage = 'The code you entered is incorrect. Please check and try again.';
  }
  return errorMessage;
}

export function mfaHashedTokenWasMinted(hashedToken: unknown): boolean {
  return typeof hashedToken === 'string' && hashedToken.trim().length > 0;
}
