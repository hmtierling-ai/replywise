/**
 * Better Auth `disableSignUp` for one sign-in method. Applied to both email+password and the
 * Google social provider: new accounts are refused, existing users still sign in.
 */
export function signupOptions(allow: boolean): { disableSignUp: boolean } {
  return { disableSignUp: !allow };
}
