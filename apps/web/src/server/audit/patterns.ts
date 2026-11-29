/**
 * Substrings that mark an audit action as an error (`auth.login_failure`,
 * `notification.failed`, ...). Matched case-sensitively against the dotted
 * action string.
 */
export const AUDIT_ERROR_PATTERNS: string[] = ['failure', '.failed'];
