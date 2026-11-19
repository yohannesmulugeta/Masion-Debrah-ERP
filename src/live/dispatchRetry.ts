// Retain an ambiguous physical release across a refresh without retaining
// customer contact details in browser storage.
export async function dispatchRetry(
  scope: string,
  payload: object,
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
) {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(JSON.stringify([scope, payload])),
  );
  const name =
    'maison-dispatch-' + Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('');
  const key = storage.getItem(name) ?? crypto.randomUUID();
  storage.setItem(name, key);
  return { key, complete: () => storage.removeItem(name) };
}
