export const pinKey = "household-pin";

type PinHash = { salt: string; digest: string };
type HouseholdPin = { version: 1; revision: number; hash: PinHash | null };

export class PinChanged extends Error {
  constructor() {
    super(
      "The household PIN changed in another tab. Close this form and try again.",
    );
  }
}

export function readPin(value: unknown): HouseholdPin {
  if (value === undefined) return { version: 1, revision: 0, hash: null };
  const record = value as HouseholdPin | null;
  if (
    record?.version !== 1 ||
    !Number.isSafeInteger(record.revision) ||
    record.revision < 1 ||
    (record.hash !== null &&
      (!/^[0-9a-f]{32}$/.test(record.hash?.salt) ||
        !/^[0-9a-f]{64}$/.test(record.hash?.digest)))
  ) {
    throw new Error("The household PIN settings could not be read.");
  }
  return record;
}

export function checkPinRevision(value: unknown, expected: number) {
  if (readPin(value).revision !== expected) throw new PinChanged();
}

function hex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

async function derivePin(pin: string, salt: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(pin),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      iterations: 100_000,
      salt: encoder.encode(salt),
    },
    key,
    256,
  );
  return hex(new Uint8Array(bits));
}

export async function hashPin(pin: string): Promise<PinHash> {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  return { salt, digest: await derivePin(pin, salt) };
}

export async function matchesPin(pin: string, hash: PinHash) {
  return (await derivePin(pin, hash.salt)) === hash.digest;
}
