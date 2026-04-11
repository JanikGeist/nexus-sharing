import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import * as jwt from 'jsonwebtoken';
import { DelegationGuard } from '../src/authz/delegation.guard';

const INTERNAL_SECRET = 'test-internal-secret-32-bytes!!!';
const ISSUER = 'http://auth.localhost';

function makeCtx(headers: Record<string, string>): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ headers }),
    }),
  } as unknown as ExecutionContext;
}

function mintToken(
  payload: Record<string, unknown>,
  secret = INTERNAL_SECRET,
  issuer = ISSUER,
): string {
  return jwt.sign(payload, secret, { algorithm: 'HS256', expiresIn: '60s', issuer });
}

describe('DelegationGuard', () => {
  let guard: DelegationGuard;

  beforeEach(() => {
    process.env['INTERNAL_JWT_SECRET'] = INTERNAL_SECRET;
    process.env['INTERNAL_JWT_ISSUER'] = ISSUER;
    process.env['ALLOWED_CALLERS'] = '';
    guard = new DelegationGuard();
  });

  afterEach(() => {
    delete process.env['INTERNAL_JWT_SECRET'];
    delete process.env['INTERNAL_JWT_ISSUER'];
    delete process.env['ALLOWED_CALLERS'];
  });

  it('accepts a valid token with no caller restriction', () => {
    const token = mintToken({ caller: 'nexus-files' });
    const ctx = makeCtx({ authorization: `Bearer ${token}` });
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('accepts a valid token when caller is in ALLOWED_CALLERS', () => {
    process.env['ALLOWED_CALLERS'] = 'nexus-files,nexus-auth';
    const token = mintToken({ caller: 'nexus-files' });
    const ctx = makeCtx({ authorization: `Bearer ${token}` });
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it('throws ForbiddenException when caller is not in ALLOWED_CALLERS', () => {
    process.env['ALLOWED_CALLERS'] = 'nexus-auth';
    const token = mintToken({ caller: 'nexus-files' });
    const ctx = makeCtx({ authorization: `Bearer ${token}` });
    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenException);
  });

  it('throws UnauthorizedException when Authorization header is missing', () => {
    const ctx = makeCtx({});
    expect(() => guard.canActivate(ctx)).toThrow(UnauthorizedException);
  });

  it('throws UnauthorizedException when token is signed with wrong secret', () => {
    const token = mintToken({ caller: 'nexus-files' }, 'wrong-secret-000000000000000000000');
    const ctx = makeCtx({ authorization: `Bearer ${token}` });
    expect(() => guard.canActivate(ctx)).toThrow(UnauthorizedException);
  });

  it('throws UnauthorizedException when token is expired', () => {
    // Expired 60s ago — beyond the 30s clockTolerance
    const iat = Math.floor(Date.now() / 1000) - 120;
    const exp = iat + 60;
    const token = jwt.sign({ caller: 'nexus-files', iat, exp }, INTERNAL_SECRET, {
      algorithm: 'HS256',
      issuer: ISSUER,
    });
    const ctx = makeCtx({ authorization: `Bearer ${token}` });
    expect(() => guard.canActivate(ctx)).toThrow(UnauthorizedException);
  });

  it('throws UnauthorizedException when issuer does not match', () => {
    const token = mintToken({ caller: 'nexus-files' }, INTERNAL_SECRET, 'http://wrong.localhost');
    const ctx = makeCtx({ authorization: `Bearer ${token}` });
    expect(() => guard.canActivate(ctx)).toThrow(UnauthorizedException);
  });

  it('throws UnauthorizedException for a completely invalid token string', () => {
    const ctx = makeCtx({ authorization: 'Bearer not.a.jwt' });
    expect(() => guard.canActivate(ctx)).toThrow(UnauthorizedException);
  });
});
