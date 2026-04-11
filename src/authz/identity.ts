export interface Identity {
  userId: string;
  email: string;
  username: string;
  roles: string[];
}

export function isAdmin(identity: Identity): boolean {
  return identity.roles.includes('ROLE_ADMIN');
}

/**
 * Parses the X-User-Roles header. Traefik JWT plugin can inject the roles claim
 * in different formats depending on the JWT library used:
 *   - JSON array:              '["ROLE_ADMIN","ROLE_USER"]'
 *   - Go fmt.Sprint of slice:  '[ROLE_ADMIN ROLE_USER]'
 *   - Comma-separated:         'ROLE_ADMIN,ROLE_USER'
 */
export function parseRolesHeader(header: string): string[] {
  const trimmed = header.trim();
  if (trimmed === '' || trimmed === '[]') return [];

  const json: unknown = (() => {
    try {
      return JSON.parse(trimmed);
    } catch {
      return null;
    }
  })();
  if (Array.isArray(json)) {
    return filterRoles((json as unknown[]).map(String));
  }

  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    const inner = trimmed.slice(1, -1);
    return filterRoles(inner.split(/[\s,]+/).map((s) => s.trim()));
  }

  return filterRoles(trimmed.split(',').map((s) => s.trim()));
}

function filterRoles(roles: string[]): string[] {
  return roles.filter((r) => r.startsWith('ROLE_'));
}
