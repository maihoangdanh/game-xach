import { createHash, randomBytes, randomUUID } from 'node:crypto';
import argon2 from 'argon2';
import type { Pool, PoolClient } from 'pg';
import { transaction } from './database.ts';
import { ensure, isPgError, ServiceError } from './errors.ts';

export interface Registration { username: string; displayName: string; password: string }
export interface UserView { id: string; username: string; displayName: string; role: 'USER' | 'ADMIN'; balance: string }
interface UserRow { id: string; username: string; display_name: string; role: 'USER' | 'ADMIN'; password_hash: string }
export interface AuthenticatedUser extends UserView { sessionId: string }
const HASH_OPTIONS = { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;
const SESSION_MS = 7 * 24 * 60 * 60 * 1_000;
export function tokenHash(token: string): string { return createHash('sha256').update(token).digest('hex'); }
function normalizeUsername(input: string): string { return input.normalize('NFKC').trim().toLowerCase(); }
function validateRegistration(input: Registration) {
  ensure(typeof input.username === 'string' && typeof input.password === 'string' && typeof input.displayName === 'string','INVALID_INPUT',400);
  const username = input.username.normalize('NFKC').trim();
  const displayName = input.displayName.trim();
  ensure(/^[a-zA-Z0-9_]{3,32}$/.test(username) && displayName.length >= 1 && displayName.length <= 40,'INVALID_INPUT',400);
  ensure(input.password.length >= 10 && input.password.length <= 128,'INVALID_INPUT',400);
  return { username, usernameNormalized: normalizeUsername(username), displayName };
}

/** Returns/locks an active session; SHARE prevents logout/re-login racing a committed game command. */
export async function authenticate(client: Pool | PoolClient, token: string, now: number, lock = false): Promise<AuthenticatedUser> {
  ensure(typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token),'AUTH_REQUIRED',401);
  const result = await client.query<UserRow & { balance: string; session_id: string }>(`
    SELECT u.id,u.username,u.display_name,u.role,a.balance,s.id AS session_id
    FROM sessions s JOIN users u ON u.id=s.user_id JOIN accounts a ON a.user_id=u.id
    WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>$2
    ${lock ? 'FOR SHARE OF s' : ''}`, [tokenHash(token),new Date(now)]);
  const row = result.rows[0];
  ensure(row,'AUTH_REQUIRED',401);
  return { id: row.id, username: row.username, displayName: row.display_name, role: row.role, balance: row.balance, sessionId: row.session_id };
}

export class AuthService {
  readonly pool: Pool;
  readonly clock: () => number;
  private readonly dummyHash: Promise<string>;
  constructor(pool: Pool, clock: () => number = Date.now) {
    this.pool = pool; this.clock = clock;
    this.dummyHash = argon2.hash(randomBytes(32),HASH_OPTIONS);
  }

  private async limit(key: string, maximum: number): Promise<void> {
    const now = this.clock();
    const result = await this.pool.query<{attempts: number}>(`
      INSERT INTO auth_limits(key_hash,attempts,window_start) VALUES($1,1,$2)
      ON CONFLICT(key_hash) DO UPDATE SET
        attempts=CASE WHEN auth_limits.window_start <= $2::timestamptz - interval '15 minutes' THEN 1 ELSE auth_limits.attempts+1 END,
        window_start=CASE WHEN auth_limits.window_start <= $2::timestamptz - interval '15 minutes' THEN $2 ELSE auth_limits.window_start END
      RETURNING attempts`,[tokenHash(key),new Date(now)]);
    ensure(result.rows[0]!.attempts <= maximum,'RATE_LIMITED',429);
  }

  private async create(input: Registration, role: 'USER' | 'ADMIN'): Promise<UserView> {
    const clean = validateRegistration(input);
    const passwordHash = await argon2.hash(input.password,HASH_OPTIONS);
    try {
      return await transaction(this.pool,async client => {
        if (role === 'ADMIN') {
          await client.query('SELECT pg_advisory_xact_lock(731402)');
          const admins = await client.query("SELECT id FROM users WHERE role='ADMIN' LIMIT 1");
          ensure(!admins.rowCount,'ADMIN_ALREADY_EXISTS');
        }
        const id = randomUUID();
        await client.query('INSERT INTO users(id,username,username_normalized,display_name,password_hash,role) VALUES($1,$2,$3,$4,$5,$6)',[id,clean.username,clean.usernameNormalized,clean.displayName,passwordHash,role]);
        await client.query('INSERT INTO accounts(user_id) VALUES($1)',[id]);
        return { id, username: clean.username, displayName: clean.displayName, role, balance: '0' };
      });
    } catch (error) {
      if (isPgError(error,'23505')) throw new ServiceError('USERNAME_TAKEN');
      throw error;
    }
  }

  async register(input: Registration, ip: string): Promise<UserView> {
    await this.limit(`register-ip:${ip}`,10);
    return this.create(input,'USER');
  }
  /** Local deployment command only. Never exposed as an HTTP role-setting endpoint. */
  async bootstrapAdmin(input: Registration): Promise<UserView> { return this.create(input,'ADMIN'); }

  async login(username: string, password: string, ip: string): Promise<{user: UserView; token: string; expiresAt: number}> {
    ensure(typeof username === 'string' && username.length <= 128 && typeof password === 'string' && password.length <= 128,'INVALID_CREDENTIALS',401);
    await this.limit(`login-ip:${ip}`,60);
    await this.limit(`login-user:${normalizeUsername(username)}`,10);
    const found = await this.pool.query<UserRow>('SELECT id,username,display_name,role,password_hash FROM users WHERE username_normalized=$1',[normalizeUsername(username)]);
    const row = found.rows[0];
    const valid = await argon2.verify(row?.password_hash ?? await this.dummyHash,password);
    ensure(row && valid,'INVALID_CREDENTIALS',401);
    const now = this.clock(), token = randomBytes(32).toString('base64url'), expiresAt = now + SESSION_MS;
    return transaction(this.pool,async client => {
      await client.query('SELECT id FROM users WHERE id=$1 FOR NO KEY UPDATE',[row.id]);
      await client.query('UPDATE sessions SET revoked_at=$2 WHERE user_id=$1 AND revoked_at IS NULL',[row.id,new Date(now)]);
      await client.query('INSERT INTO sessions(id,user_id,token_hash,expires_at) VALUES($1,$2,$3,$4)',[randomUUID(),row.id,tokenHash(token),new Date(expiresAt)]);
      const account = await client.query<{balance: string}>('SELECT balance FROM accounts WHERE user_id=$1',[row.id]);
      return { token, expiresAt, user: { id: row.id, username: row.username, displayName: row.display_name, role: row.role, balance: account.rows[0]!.balance } };
    });
  }
  async me(token: string): Promise<UserView> {
    const { sessionId: _sessionId, ...user } = await authenticate(this.pool,token,this.clock());
    return user;
  }
  async logout(token: string): Promise<void> {
    ensure(typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token),'AUTH_REQUIRED',401);
    await this.pool.query('UPDATE sessions SET revoked_at=$2 WHERE token_hash=$1 AND revoked_at IS NULL',[tokenHash(token),new Date(this.clock())]);
  }
}
