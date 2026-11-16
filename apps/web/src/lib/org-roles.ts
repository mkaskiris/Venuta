/**
 * Whether a Member with `role` may edit the Org's name and logo. Mirrors the
 * organization plugin's `organization: ["update"]` permission (owner and admin,
 * see `memberRoles` in #/lib/auth), which is what the server enforces.
 */
export function canEditOrg(role: string) {
  return role === 'owner' || role === 'admin'
}
