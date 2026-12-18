import { randomBytes, randomUUID } from 'node:crypto';
import {
  generateAuthenticationOptions, generateRegistrationOptions,
  verifyAuthenticationResponse, verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { z } from 'zod';
import { requireInput, type Person } from './model.js';
import type { Store } from './store.js';

const basicResponse = z.object({ type: z.literal('public-key'), id: z.string(), rawId: z.string(), clientExtensionResults: z.object({}) });
const registration = basicResponse.extend({ response: z.object({ clientDataJSON: z.string(), attestationObject: z.string() }) });
const assertion = basicResponse.extend({ response: z.object({
  clientDataJSON: z.string(), authenticatorData: z.string(), signature: z.string(), userHandle: z.string().optional(),
}) });
const start = z.object({ intent: z.enum(['register','login']), name: z.string().trim().max(60).optional(), invite: z.uuid().optional() });
const timeout = 120_000;
const nowInMilliseconds = '(extract(epoch FROM statement_timestamp()) * 1000)::bigint';

export function createPasskeys(store: Store, origin: string) {
  const rpID = new URL(origin).hostname;
  const db = store.db;

  async function begin(payload: unknown, actor?: Person, verifiedInvite?: string) {
    const data = start.parse(payload);
    requireInput(!actor || data.intent === 'register','Ya iniciaste sesión.');
    const person = actor ?? { id: randomUUID(), name: data.name ?? '' };
    if (data.intent === 'register') requireInput(person.name,'Ingresá el nombre para tu perfil.');
    const options = data.intent === 'login'
      ? await generateAuthenticationOptions({ rpID, timeout, userVerification: 'required' })
      : await generateRegistrationOptions({ rpID, rpName: 'IOLX', timeout, userName: person.name, userDisplayName: person.name,
          userID: new TextEncoder().encode(person.id), attestationType: 'none',
          authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
          excludeCredentials: (await db.all('SELECT id FROM iolx.passkeys WHERE owner=$1',person.id)).map(row => ({ id: String(row.id) })),
        });
    const ticket = randomBytes(32).toString('base64url');
    await db.run(`DELETE FROM iolx.passkey_challenges WHERE expires <= ${nowInMilliseconds}`);
    await db.run(`INSERT INTO iolx.passkey_challenges (ticket,challenge,intent,actor,person,name,invite,expires)
      VALUES ($1,$2,$3,$4,$5,$6,$7,${nowInMilliseconds} + $8::bigint)`,
      ticket, options.challenge, data.intent, actor?.id ?? null, person.id, person.name, verifiedInvite || data.invite || '', timeout);
    return { ticket, options };
  }

  async function finish(ticket: string, payload: unknown, actor?: Person) {
    const saved = await db.get(`DELETE FROM iolx.passkey_challenges WHERE ticket=$1
      RETURNING challenge,intent,actor,person,name,invite,expires > ${nowInMilliseconds} AS valid`,ticket);
    requireInput(saved && saved.valid === true && (saved.actor ?? undefined) === actor?.id,
      'Venció el intento. Volvé a usar tu dispositivo.');
    const expected = { expectedChallenge: String(saved.challenge), expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true };
    let person: Person;
    if (saved.intent === 'register') {
      const response = registration.parse(payload);
      const result = await verifyRegistrationResponse({ response, ...expected });
      requireInput(result.verified,'Tu dispositivo no pudo confirmar el acceso.');
      const credential = result.registrationInfo.credential;
      person = { id: String(saved.person), name: String(saved.name) };
      await db.transaction(async () => {
        if (!actor) await store.newProfile(person.name,person.id);
        const inserted = await db.run(`INSERT INTO iolx.passkeys (id,owner,public_key,counter)
          VALUES ($1,$2,$3,$4) ON CONFLICT (id) DO NOTHING`,
          credential.id,person.id,Buffer.from(credential.publicKey),credential.counter);
        requireInput(inserted,'Ese dispositivo ya tiene una credencial registrada.');
      });
    } else {
      const response = assertion.parse(payload);
      const row = await db.get(`SELECT k.public_key,k.counter,p.id,p.name
        FROM iolx.passkeys k JOIN iolx.people p ON p.id=k.owner WHERE k.id=$1`,response.id);
      requireInput(row && row.public_key instanceof Uint8Array,'Este dispositivo no tiene acceso a ese perfil.');
      person = { id: String(row.id), name: String(row.name) };
      requireInput(response.response.userHandle === Buffer.from(person.id).toString('base64url'),'No pudimos verificar el perfil.');
      const result = await verifyAuthenticationResponse({ response, ...expected,
        credential: { id: response.id, publicKey: Uint8Array.from(row.public_key), counter: Number(row.counter) },
      });
      requireInput(result.verified,'Tu dispositivo no pudo confirmar el acceso.');
      const updated = await db.run('UPDATE iolx.passkeys SET counter=$1 WHERE id=$2 AND counter=$3',
        result.authenticationInfo.newCounter,response.id,Number(row.counter));
      requireInput(updated,'Volvé a confirmar el acceso con tu dispositivo.');
    }
    return { person, invite: String(saved.invite) };
  }
  async function hasDevice(owner: string) {
    return Boolean(await db.get('SELECT 1 FROM iolx.passkeys WHERE owner=$1 LIMIT 1',owner));
  }
  return { begin, finish, hasDevice };
}
