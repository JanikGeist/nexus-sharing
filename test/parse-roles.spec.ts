import { parseRolesHeader } from '../src/authz/identity';

describe('parseRolesHeader', () => {
  it('strips oauth2-proxy role: prefix from Keycloak realm roles', () => {
    expect(parseRolesHeader('role:ROLE_ADMIN,role:ROLE_USER,role:offline_access')).toEqual([
      'ROLE_ADMIN',
      'ROLE_USER',
    ]);
  });

  it('returns empty array for empty string', () => {
    expect(parseRolesHeader('')).toEqual([]);
  });

  it('returns empty array for empty JSON array', () => {
    expect(parseRolesHeader('[]')).toEqual([]);
  });

  it('parses JSON array format', () => {
    expect(parseRolesHeader('["ROLE_ADMIN","ROLE_USER"]')).toEqual(['ROLE_ADMIN', 'ROLE_USER']);
  });

  it('parses Go fmt.Sprint format', () => {
    expect(parseRolesHeader('[ROLE_ADMIN ROLE_USER]')).toEqual(['ROLE_ADMIN', 'ROLE_USER']);
  });

  it('parses comma-separated format', () => {
    expect(parseRolesHeader('ROLE_ADMIN,ROLE_USER')).toEqual(['ROLE_ADMIN', 'ROLE_USER']);
  });

  it('filters out non-ROLE_ prefixed entries', () => {
    expect(parseRolesHeader('["ROLE_USER","offline_access","default-roles-nexus"]')).toEqual([
      'ROLE_USER',
    ]);
  });
});
