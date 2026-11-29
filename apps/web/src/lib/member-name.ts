/**
 * The name other members see for an account. Accounts sign in with an email
 * (stored in `users.username`), and that email is private: it is only ever
 * shown to the account itself and to admins. Everyone else sees the display
 * name, or a neutral "Member N" when none is set.
 */
export function publicMemberName(member: { id: number; displayName: string | null }): string {
  const name = member.displayName?.trim();
  return name ? name : `Member ${member.id}`;
}
