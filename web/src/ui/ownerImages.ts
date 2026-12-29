import { isFlightPage } from "../app/pageRoute.ts";
import { SvelteMap } from "svelte/reactivity";

// A confirmed upload changes all sizes for one owner. Existing portrait readers update without reloading the flight session.
const portraitRevisions = new SvelteMap<number, number>();

export function portraitPublished(characterID: number): void {
  if (!isFlightPage() || !Number.isSafeInteger(characterID) || characterID <= 0) return;
  portraitRevisions.set(characterID, Math.max(Date.now(), (portraitRevisions.get(characterID) ?? 0) + 1));
}

// An owner's picture from the image server the game server names (eve/client/script/ui/services/evePhotosvc.py): the
// global config's 'imageserverurl', which a client has from its login (GetImageServerURL, 714 to 718), and
// RemoteImageCacher's address on it (744 to 772): the server's, with a slash after it, then the kind, "/<id>_<size>"
// and the suffix. Where the server names none the cacher cannot operate, and the client shows its default picture.

/** Keep the flight pages on the same loopback image origin allowed by the local content policy. */
export function flightImageServer(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.origin !== "http://127.0.0.1:26001" || url.protocol !== "http:" || url.username || url.password || url.search || url.hash) return null;
    return url.href;
  } catch { return null; }
}

/** RemoteImageCacher's address for one picture; null where the server names no image server. */
export function remoteImageUrl(
  imageServer: string | null,
  cacheItem: "Alliance" | "Corporation" | "Character",
  itemID: number,
  size: number,
  suffix: ".png" | ".jpg",
): string | null {
  if (isFlightPage()) imageServer = flightImageServer(imageServer);
  if (imageServer === null || !Number.isSafeInteger(itemID) || itemID <= 0) return null;
  // (An empty address is the cacher's own placeholder: 'http://xxx.dev.image/'.)
  let base = imageServer === "" ? "http://xxx.dev.image/" : imageServer.trim();
  if (!base.endsWith("/")) base += "/";
  return `${base}${cacheItem}/${itemID}_${size}${suffix}`;
}

/** PORTRAIT_SIZES (evePhotosvc.py 34): the sizes a portrait is asked in. */
const PORTRAIT_SIZES = [32, 64, 128, 256, 512] as const;

/** photo.GetPortrait(charID, size) (371 to 395): FindBestPortraitSize's size, the image server's .jpg at it. */
export function portraitUrl(imageServer: string | null, characterID: number, size: number): string | null {
  const best: number = PORTRAIT_SIZES.find((each) => each >= size) ?? 512;
  const url = remoteImageUrl(imageServer, "Character", characterID, best, ".jpg");
  const revision = url && isFlightPage() ? portraitRevisions.get(characterID) : undefined;
  return revision ? `${url}?v=${revision}` : url;
}

/** GetPortraitDefaultIcon (416 to 421): the silhouette the client shows where the image server has no portrait. */
export function portraitDefaultPath(size: number): string {
  const best: number = PORTRAIT_SIZES.find((each) => each >= size) ?? 512;
  return best > 64 ? "res:/UI/Texture/silhouette.png" : "res:/UI/Texture/silhouette_64.png";
}

/** photo.GetAllianceLogo(allianceID, 128): an alliance's logo as eveIcon.GetLogoIcon and GetOwnerLogo ask it. */
export function allianceLogoUrl(imageServer: string | null, allianceID: number): string | null {
  return remoteImageUrl(imageServer, "Alliance", allianceID, 128, ".png");
}
