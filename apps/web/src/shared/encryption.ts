import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

function encryptionKey() {
  const key = process.env.IOLX_ENCRYPTION_KEY ?? '';
  if (!/^[\da-f]{64}$/i.test(key)) throw new Error('IOLX_ENCRYPTION_KEY must contain exactly 32 bytes in hexadecimal');
  return Buffer.from(key,'hex');
}

export function seal(data: unknown, aad: string) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm',encryptionKey(),nonce);
  cipher.setAAD(Buffer.from(aad));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(data),'utf8'),cipher.final()]);
  return Buffer.concat([nonce,cipher.getAuthTag(),ciphertext]);
}

export function unseal(data: unknown, aad: string): unknown {
  if (!(data instanceof Uint8Array) || data.length < 28) throw new Error('Invalid encrypted record');
  const decipher = createDecipheriv('aes-256-gcm',encryptionKey(),data.subarray(0,12));
  decipher.setAAD(Buffer.from(aad));
  decipher.setAuthTag(data.subarray(12,28));
  const plaintext = Buffer.concat([decipher.update(data.subarray(28)),decipher.final()]);
  return JSON.parse(plaintext.toString('utf8'));
}
