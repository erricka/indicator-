export async function registerForPush() {
  return null;
}

export async function unregisterPush() {}

export type PushData = Record<string, unknown>;

export const pushRegistered = () => false;

export async function showOnPhone(_title: string, _body: string, _data: PushData) {}

export function listenForPush(_open: (data: PushData) => void) {
  return undefined;
}
