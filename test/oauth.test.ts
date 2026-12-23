import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { Browser, startLive, type Live } from './live.js';

/**
 * Sign-in with Google and GitHub against a stand-in provider that follows the
 * authorization-code flow with PKCE. The real providers are not contacted.
 */

interface Account {
  sub?: string;
  email?: string;
  email_verified?: boolean;
  given_name?: string;
  id?: number;
  login?: string;
}

let live: Live;
let providers: Parameters<typeof startLive>[0];
let provider: Server;
let providerUrl: string;
/** The account the stand-in signs in for the next authorize request. */
let nextAccount: Account = {};
const codes = new Map<string, { challenge: string; account: Account; redirectUri: string }>();
const tokens = new Map<string, Account>();
let tokenRequests: URLSearchParams[] = [];

before(async () => {
  provider = createServer(async (req, res) => {
    const url = new URL(req.url!, 'http://provider');
    if (url.pathname === '/authorize') {
      const code = `code-${codes.size + 1}`;
      codes.set(code, {
        challenge: url.searchParams.get('code_challenge')!,
        account: nextAccount,
        redirectUri: url.searchParams.get('redirect_uri')!,
      });
      const back = new URL(url.searchParams.get('redirect_uri')!);
      back.searchParams.set('code', code);
      back.searchParams.set('state', url.searchParams.get('state')!);
      res.writeHead(302, { Location: back.toString() }).end();
    } else if (url.pathname === '/token') {
      let body = '';
      for await (const chunk of req) body += chunk;
      const form = new URLSearchParams(body);
      tokenRequests.push(form);
      const issued = codes.get(form.get('code') ?? '');
      codes.delete(form.get('code') ?? '');
      const verifierOk =
        issued && createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url') === issued.challenge;
      if (!issued || !verifierOk || form.get('client_secret') !== 'secret' || form.get('redirect_uri') !== issued.redirectUri) {
        res.writeHead(400, { 'Content-Type': 'application/json' }).end('{"error":"invalid_grant"}');
        return;
      }
      const token = `token-${tokens.size + 1}`;
      tokens.set(token, issued.account);
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ access_token: token }));
    } else if (url.pathname === '/user') {
      const account = tokens.get((req.headers.authorization ?? '').replace('Bearer ', ''));
      res.writeHead(account ? 200 : 401, { 'Content-Type': 'application/json' }).end(JSON.stringify(account ?? {}));
    } else {
      res.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve) => provider.listen(0, '127.0.0.1', resolve));
  providerUrl = `http://127.0.0.1:${(provider.address() as AddressInfo).port}`;
  const endpoints = { authorizeUrl: `${providerUrl}/authorize`, tokenUrl: `${providerUrl}/token`, userUrl: `${providerUrl}/user` };
  providers = {
    google: { clientId: 'google-client', clientSecret: 'secret', ...endpoints },
    github: { clientId: 'github-client', clientSecret: 'secret', ...endpoints },
  };
  live = await startLive(providers);
});

after(async () => {
  provider.close();
  await live.close();
});

/** Goes through a provider sign-in in `browser` as `account`, and returns where the room sends it last. */
async function signInWith(browser: Browser, name: 'google' | 'github', account: Account, body: Record<string, unknown> = {}) {
  const start = await browser.api('POST', `/api/auth/${name}/start`, body);
  assert.equal(start.status, 200, JSON.stringify(start.body));
  nextAccount = account;
  const atProvider = await fetch(start.body.url, { redirect: 'manual' });
  const done = await browser.visit(atProvider.headers.get('location')!);
  assert.equal(done.status, 302);
  return { location: done.location, authorizeUrl: new URL(start.body.url) };
}

const samGitHub = { id: 4242, login: 'sam-builds' };

test('only configured providers are offered, and the request to the provider carries PKCE and state', async () => {
  const anyone = new Browser(live.url);
  assert.deepEqual((await anyone.api('GET', '/api/auth/providers')).body.providers, ['google', 'github']);
  assert.equal((await anyone.api('POST', '/api/auth/gitlab/start', {})).status, 404);

  const { authorizeUrl } = await signInWith(anyone, 'google', { sub: 'nobody', email: 'nobody@example.com' });
  assert.equal(authorizeUrl.searchParams.get('client_id'), 'google-client');
  assert.equal(authorizeUrl.searchParams.get('redirect_uri'), `${live.url}/auth/google/callback`);
  assert.equal(authorizeUrl.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(authorizeUrl.searchParams.get('state')!.length >= 24);
  assert.equal(authorizeUrl.searchParams.get('prompt'), 'select_account', 'Google shows its account chooser');
  assert.equal((await anyone.api('GET', '/api/auth/providers')).body.restricted, false);
});

test('with SIGN_IN_EMAILS set, only those addresses make a new account; linked accounts and invites still work', async () => {
  const gated = await startLive(providers, { signInEmails: ['riya@example.com'] });
  try {
    const visitor = new Browser(gated.url);
    assert.equal((await visitor.api('GET', '/api/auth/providers')).body.restricted, true);

    const stranger = { sub: 'stranger-1', email: 'stranger@example.com', given_name: 'Stranger' };
    assert.equal((await signInWith(visitor, 'google', stranger)).location, '/?auth=not_allowed');
    assert.equal((await visitor.api('GET', '/api/me')).status, 401, 'nobody is signed in');

    const unverified = { sub: 'riya-fake', email: 'riya@example.com', email_verified: false, given_name: 'Riya' };
    assert.equal((await signInWith(visitor, 'google', unverified)).location, '/?auth=not_allowed', 'an unverified address does not count');

    const riya = { sub: 'riya-1', email: 'Riya@Example.com', given_name: 'Riya' };
    assert.equal((await signInWith(visitor, 'google', riya)).location, '/', 'the listed address, in any case');
    assert.equal((await visitor.api('GET', '/api/me')).body.me.name, 'Riya');

    // An invite is the owner's own yes: it lets in an address that is not listed.
    const invite = (await gated.tara.api('POST', `/api/rooms/${gated.roomId}/invites`, {})).body.url.split('#')[1];
    const friend = new Browser(gated.url);
    assert.equal((await signInWith(friend, 'google', stranger, { invite, name: '' })).location, `/?room=${gated.roomId}`);

    // Once linked, that account signs in again without an invite.
    const later = new Browser(gated.url);
    assert.equal((await signInWith(later, 'google', stranger)).location, '/');
    assert.equal((await later.api('GET', '/api/me')).body.me.name, 'Stranger');
  } finally {
    await gated.close();
  }
});

test('a provider account nobody linked makes a new person with no rooms, who signs in as the same person next time', async () => {
  const newcomer = new Browser(live.url);
  const account = { sub: 'newcomer-1', email: 'riya@example.com', given_name: 'Riya' };
  assert.equal((await signInWith(newcomer, 'google', account)).location, '/');
  const me = (await newcomer.api('GET', '/api/me')).body;
  assert.equal(me.me.name, 'Riya', 'the name comes from the account');
  assert.deepEqual(me.rooms, [], 'signing in gets nobody into a room');
  assert.deepEqual(me.identities, [{ provider: 'google', label: 'riya@example.com' }]);

  // The room's members do not see the newcomer.
  const members = (await live.tara.api('GET', `/api/rooms/${live.roomId}`)).body.members as { name: string }[];
  assert.ok(members.some((m) => m.name === 'Tara'));
  assert.ok(!members.some((m) => m.name === 'Riya'));

  const again = new Browser(live.url);
  assert.equal((await signInWith(again, 'google', account)).location, '/');
  assert.equal((await again.api('GET', '/api/me')).body.me.id, me.me.id, 'the same person, not a second one');

  // A second newcomer whose name is taken gets a free one.
  const twin = new Browser(live.url);
  await signInWith(twin, 'google', { sub: 'newcomer-2', email: 'riya.k@example.com', given_name: 'Riya' });
  assert.equal((await twin.api('GET', '/api/me')).body.me.name, 'Riya2');
});

test('joining with an invite and a GitHub account creates the person, who can then sign in anywhere with it', async () => {
  const invite = (await live.tara.api('POST', `/api/rooms/${live.roomId}/invites`, {})).body.url.split('#')[1];

  const laptop = new Browser(live.url);
  const joined = await signInWith(laptop, 'github', samGitHub, { invite, name: '' });
  assert.equal(joined.location, `/?room=${live.roomId}`, 'the page opens on the room the invite was for');
  const me = (await laptop.api('GET', '/api/me')).body;
  assert.equal(me.me.name, 'sam-builds', 'the name comes from the account when none was typed');
  assert.deepEqual(me.identities, [{ provider: 'github', label: 'sam-builds' }]);
  assert.equal(me.rooms[0].name, 'Workshop');

  const phone = new Browser(live.url);
  assert.equal((await signInWith(phone, 'github', samGitHub)).location, '/');
  assert.equal((await phone.api('GET', '/api/me')).body.me.id, me.me.id, 'the same person, with no invite this time');

  // The invite was used up by the first join.
  const third = new Browser(live.url);
  assert.equal((await third.api('POST', '/api/auth/github/start', { invite })).status, 404);
});

test('a signed-in person links an account from the menu, and it cannot be linked to a second person', async () => {
  const taraGoogle = { sub: 'g-1001', email: 'v@example.com', given_name: 'V' };
  assert.equal((await signInWith(live.tara, 'google', taraGoogle, { link: true })).location, '/?auth=linked');
  assert.deepEqual((await live.tara.api('GET', '/api/me')).body.identities, [{ provider: 'google', label: 'v@example.com' }]);

  const elsewhere = new Browser(live.url);
  assert.equal((await signInWith(elsewhere, 'google', taraGoogle)).location, '/');
  assert.equal((await elsewhere.api('GET', '/api/me')).body.me.name, 'Tara');

  assert.equal((await signInWith(live.sam, 'google', taraGoogle, { link: true })).location, '/?auth=already_linked');
  assert.deepEqual((await live.sam.api('GET', '/api/me')).body.identities, []);

  // Linking needs a signed-in person.
  assert.equal((await new Browser(live.url).api('POST', '/api/auth/google/start', { link: true })).status, 401);

  // Once unlinked, the account no longer signs in as Tara: it makes a new person of its own.
  await live.tara.api('POST', '/api/identities/google/unlink', {});
  const afterUnlink = new Browser(live.url);
  assert.equal((await signInWith(afterUnlink, 'google', taraGoogle)).location, '/');
  const stranger = (await afterUnlink.api('GET', '/api/me')).body;
  assert.notEqual(stranger.me.name, 'Tara');
  assert.deepEqual(stranger.rooms, []);
});

test('a sign-in can only be finished by the browser that started it, and only once', async () => {
  const victim = new Browser(live.url);
  const attacker = new Browser(live.url);

  // The attacker starts a sign-in with their own linked account and hands the victim the callback address.
  const start = await attacker.api('POST', '/api/auth/github/start', {});
  nextAccount = samGitHub;
  const callback = (await fetch(start.body.url, { redirect: 'manual' })).headers.get('location')!;

  assert.equal((await victim.visit(callback)).location, '/?auth=bad_state');
  assert.equal((await victim.api('GET', '/api/me')).status, 401, 'the victim is not signed in as the attacker');

  assert.equal((await attacker.visit(callback)).location, '/', 'the browser that started it can finish it');
  const replay = new Browser(live.url);
  assert.equal((await replay.visit(callback)).location, '/?auth=bad_state');
});

test('the code is exchanged with the client secret and the verifier, and a refused exchange signs nobody in', async () => {
  tokenRequests = [];
  await signInWith(new Browser(live.url), 'github', samGitHub);
  const sent = tokenRequests.at(-1)!;
  assert.equal(sent.get('grant_type'), 'authorization_code');
  assert.equal(sent.get('client_id'), 'github-client');
  assert.equal(sent.get('redirect_uri'), `${live.url}/auth/github/callback`);
  assert.ok(sent.get('code_verifier')!.length >= 43);

  const browser = new Browser(live.url);
  const start = await browser.api('POST', '/api/auth/github/start', {});
  const state = new URL(start.body.url).searchParams.get('state');
  const forged = await browser.visit(`${live.url}/auth/github/callback?code=made-up&state=${state}`);
  assert.equal(forged.location, '/?auth=provider_failed');
  assert.equal((await browser.api('GET', '/api/me')).status, 401);

  const cancelled = new Browser(live.url);
  const again = await cancelled.api('POST', '/api/auth/google/start', {});
  const s = new URL(again.body.url).searchParams.get('state');
  assert.equal((await cancelled.visit(`${live.url}/auth/google/callback?error=access_denied&state=${s}`)).location, '/?auth=cancelled');
});

test('someone who is signed in joins another room as themselves instead of becoming a second person', async () => {
  const room = (await live.tara.api('POST', '/api/rooms', { name: 'Side project' })).body.room;
  const invite = (await live.tara.api('POST', `/api/rooms/${room.id}/invites`, {})).body.url;

  const before = (await live.sam.api('GET', '/api/me')).body;
  const joined = await live.sam.join(invite, { name: 'ignored-name' });
  assert.equal(joined.id, before.me.id);
  const rooms = (await live.sam.api('GET', '/api/me')).body.rooms.map((r: any) => r.name);
  assert.deepEqual(rooms, ['Workshop', 'Side project']);
});
