// The requests that can make the BFF read a model out of the client install (src/clientData/clientAssets.js). The BFF
// does that work one job at a time, several seconds each, and answers only when it is done. A browser opens six
// connections to one host, so a grid full of models not read before held all six, and the icons and the pilot's own ship
// waited behind every station and gate. So only a few of these requests are sent at once; the rest wait here. Those
// marked `first` (what the pilot must see: the own ship, the hangar the ship is in) have places of their own, and the BFF
// puts them at the front of its own queue. Together they leave the icons two connections.

const MOST_AT_ONCE = { ordinary: 2, first: 2 } as const;
type Kind = keyof typeof MOST_AT_ONCE;

interface Waiting { readonly url: string; send(kind: Kind): void }
const waiting: Record<Kind, Waiting[]> = { ordinary: [], first: [] };
const running: Record<Kind, number> = { ordinary: 0, first: 0 };

function sendNext(kind: Kind): void {
  while (running[kind] < MOST_AT_ONCE[kind] && waiting[kind].length) waiting[kind].shift()!.send(kind);
}

/** Fetches a /client-assets address that may have to be extracted first. */
export function requestAsset(url: string, first = false): Promise<Response> {
  return new Promise((resolve, reject) => {
    const send = (kind: Kind): void => {
      running[kind]++;
      void Promise.resolve().then(() => fetch(kind === "first" ? `${url}?first=1` : url)).then(resolve, reject).finally(() => {
        running[kind]--;
        sendNext(kind);
      });
    };
    const kind = first ? "first" : "ordinary";
    waiting[kind].push({ url, send });
    sendNext(kind);
  });
}

/** Whether ordinary requests still wait here: what nobody can see yet had better not ask now. */
export function assetsWaiting(): boolean {
  return waiting.ordinary.length > 0;
}

/** Moves a request that still waits here to the first ones: what it is for has become something the pilot must see. */
export function hurryAsset(url: string): void {
  const at = waiting.ordinary.findIndex((request) => request.url === url);
  if (at < 0) return;
  waiting.first.push(waiting.ordinary.splice(at, 1)[0]!);
  sendNext("first");
}
