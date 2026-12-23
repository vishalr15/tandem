import { createHash, randomBytes } from 'node:crypto';
import { RoomError, type Identity } from './core.js';

/**
 * Sign-in with Google and GitHub.
 *
 * A provider account signs one person in, on any device. An account nobody has linked
 * makes a new person with no rooms. A provider account never gets anyone into a room by
 * itself: rooms come from creating one, or from a room's invite link.
 */

export type ProviderName = 'google' | 'github';

export interface ProviderConfig {
  clientId: string;
  clientSecret: string;
  /** The provider's endpoints. Left out, the provider's public ones are used. */
  authorizeUrl?: string;
  tokenUrl?: string;
  userUrl?: string;
}

export type OAuthConfig = Partial<Record<ProviderName, ProviderConfig>>;

/** What the person was doing when they were sent to the provider. */
export type Intent =
  | { kind: 'signin' }
  | { kind: 'join'; invite: string; name: string; roomName: string }
  | { kind: 'link'; userId: string };

interface Pending {
  provider: ProviderName;
  verifier: string;
  redirectUri: string;
  intent: Intent;
  expiresAt: number;
}

const ENDPOINTS: Record<ProviderName, { authorizeUrl: string; tokenUrl: string; userUrl: string; scope: string }> = {
  google: {
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    userUrl: 'https://openidconnect.googleapis.com/v1/userinfo',
    scope: 'openid email profile',
  },
  github: {
    authorizeUrl: 'https://github.com/login/oauth/authorize',
    tokenUrl: 'https://github.com/login/oauth/access_token',
    userUrl: 'https://api.github.com/user',
    scope: 'read:user',
  },
};

const PENDING_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING = 500;

export function isProviderName(value: string): value is ProviderName {
  return value === 'google' || value === 'github';
}

/** Reads GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET and GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET. */
/**
 * The email addresses allowed to make a new account by signing in, from SIGN_IN_EMAILS
 * (separated by commas or spaces). Empty when it is unset: then any account may.
 */
export function signInEmailsFromEnv(env: NodeJS.ProcessEnv = process.env): string[] {
  return (env.SIGN_IN_EMAILS ?? '')
    .split(/[\s,]+/)
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export function oauthConfigFromEnv(env: NodeJS.ProcessEnv = process.env): OAuthConfig {
  const config: OAuthConfig = {};
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
    config.google = { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET };
  }
  if (env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET) {
    config.github = { clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET };
  }
  return config;
}

export class OAuth {
  private readonly pending = new Map<string, Pending>();

  constructor(
    private readonly config: OAuthConfig = {},
    private readonly now: () => number = Date.now,
  ) {}

  /** The providers that have credentials configured. */
  enabled(): ProviderName[] {
    return (['google', 'github'] as const).filter((p) => this.config[p]);
  }

  private provider(name: ProviderName) {
    const config = this.config[name];
    if (!config) throw new RoomError(404, 'no_provider', `Sign-in with ${name} is not set up on this server.`);
    return { ...ENDPOINTS[name], ...config };
  }

  /**
   * Starts a sign-in. Returns the provider address to send the browser to, and the state
   * value that the same browser must present again when the provider sends it back.
   */
  begin(name: ProviderName, redirectUri: string, intent: Intent): { url: string; state: string } {
    const p = this.provider(name);
    for (const [key, value] of this.pending) if (value.expiresAt <= this.now()) this.pending.delete(key);
    if (this.pending.size >= MAX_PENDING) throw new RoomError(429, 'slow_down', 'Too many sign-ins in progress. Try again shortly.');

    const state = randomBytes(24).toString('base64url');
    const verifier = randomBytes(32).toString('base64url');
    this.pending.set(state, { provider: name, verifier, redirectUri, intent, expiresAt: this.now() + PENDING_TTL_MS });

    const url = new URL(p.authorizeUrl);
    url.searchParams.set('client_id', p.clientId);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', p.scope);
    url.searchParams.set('state', state);
    url.searchParams.set('code_challenge', createHash('sha256').update(verifier).digest('base64url'));
    url.searchParams.set('code_challenge_method', 'S256');
    // Google offers its account chooser every time, so someone with several accounts picks one.
    if (name === 'google') url.searchParams.set('prompt', 'select_account');
    return { url: url.toString(), state };
  }

  /**
   * Finishes a sign-in the provider sent back: trades the code for the account's identity.
   * The state is used up whether or not the trade succeeds.
   */
  async finish(name: ProviderName, state: string, code: string): Promise<{ intent: Intent; identity: Identity }> {
    const started = this.pending.get(state);
    this.pending.delete(state);
    if (!started || started.provider !== name || started.expiresAt <= this.now() || !code) {
      throw new RoomError(400, 'bad_state', 'This sign-in was not started here, or it took too long.');
    }
    const p = this.provider(name);

    const tokenRes = await fetch(p.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: started.redirectUri,
        client_id: p.clientId,
        client_secret: p.clientSecret,
        code_verifier: started.verifier,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const token = (await tokenRes.json().catch(() => ({}))) as { access_token?: unknown };
    if (!tokenRes.ok || typeof token.access_token !== 'string') {
      throw new RoomError(502, 'provider_failed', `${name} did not accept the sign-in.`);
    }

    const userRes = await fetch(p.userUrl, {
      headers: { Authorization: `Bearer ${token.access_token}`, Accept: 'application/json', 'User-Agent': 'tandem' },
      signal: AbortSignal.timeout(15_000),
    });
    const profile = (await userRes.json().catch(() => ({}))) as Record<string, unknown>;
    if (!userRes.ok) throw new RoomError(502, 'provider_failed', `${name} did not return the account.`);

    const text = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');
    const identity: Identity =
      name === 'google'
        ? {
            provider: name,
            subject: text(profile.sub),
            label: text(profile.email) || text(profile.name) || 'Google account',
            suggestedName: text(profile.given_name) || text(profile.email),
            email: profile.email_verified === false ? undefined : text(profile.email).toLowerCase() || undefined,
          }
        : {
            provider: name,
            subject: text(profile.id),
            label: text(profile.login) || 'GitHub account',
            suggestedName: text(profile.login),
          };
    if (!identity.subject) throw new RoomError(502, 'provider_failed', `${name} did not say which account this is.`);
    return { intent: started.intent, identity };
  }
}
