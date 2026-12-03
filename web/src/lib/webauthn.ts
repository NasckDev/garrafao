/** WebAuthn no navegador: a API manda as opções em JSON (base64url) e recebe a credencial no mesmo formato. */

export function fromB64url(value: string): ArrayBuffer {
  const padded = (value + "=".repeat((4 - (value.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes.buffer;
}

export function toB64url(buffer: ArrayBuffer | ArrayBufferView): string {
  const bytes = buffer instanceof ArrayBuffer ? new Uint8Array(buffer) : new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  let raw = "";
  for (const b of bytes) raw += String.fromCharCode(b);
  return btoa(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

type Json = Record<string, unknown>;
type Descriptor = { id: string; type?: string; transports?: string[] };

const descriptors = (list: unknown) =>
  Array.isArray(list) ? (list as Descriptor[]).map((d) => ({ ...d, type: "public-key" as const, id: fromB64url(d.id), transports: d.transports as AuthenticatorTransport[] | undefined })) : undefined;

/** Opções de criação (cadastro de passkey) no formato que `navigator.credentials.create` espera. */
export function creationOptions(json: Json): PublicKeyCredentialCreationOptions {
  const user = json.user as { id: string; name: string; displayName: string };
  return {
    ...(json as unknown as PublicKeyCredentialCreationOptions),
    challenge: fromB64url(json.challenge as string),
    user: { ...user, id: fromB64url(user.id) },
    excludeCredentials: descriptors(json.excludeCredentials),
  };
}

/** Opções de login no formato que `navigator.credentials.get` espera. */
export function requestOptions(json: Json): PublicKeyCredentialRequestOptions {
  return {
    ...(json as unknown as PublicKeyCredentialRequestOptions),
    challenge: fromB64url(json.challenge as string),
    allowCredentials: descriptors(json.allowCredentials),
  };
}

/** Credencial devolvida pelo navegador, em JSON com base64url, para a API verificar. */
export function credentialJson(credential: PublicKeyCredential) {
  const response = credential.response as AuthenticatorAttestationResponse & AuthenticatorAssertionResponse;
  const out: Record<string, string | string[]> = { clientDataJSON: toB64url(response.clientDataJSON) };
  if ("attestationObject" in response && response.attestationObject) {
    out.attestationObject = toB64url(response.attestationObject);
    if (typeof response.getTransports === "function") out.transports = response.getTransports();
  }
  if ("authenticatorData" in response && response.authenticatorData) out.authenticatorData = toB64url(response.authenticatorData);
  if ("signature" in response && response.signature) out.signature = toB64url(response.signature);
  if ("userHandle" in response && response.userHandle) out.userHandle = toB64url(response.userHandle);
  return { id: credential.id, rawId: toB64url(credential.rawId), type: "public-key" as const, response: out };
}

export const passkeysSupported = () => typeof window !== "undefined" && typeof window.PublicKeyCredential === "function" && !!navigator.credentials;
