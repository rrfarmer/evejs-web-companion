// bookmarkSvc.ACLPrimeBookmarks. The game port primes this tuple on pilot
// selection. It updates the cache on a park save and expires it on folder
// and bookmark changes. Only active folders contribute rows to the CRowsets.

import type { Ask } from "./ask.ts";
import { decodeAccessGroup, decodeAccessGroups, decodeActiveBookmarks, decodeFolderInfo, decodeFolderList, type AccessGroup, type ActiveBookmarks, type BookmarkFolder } from "./bookmarks.ts";

/**
 * The folders the pilot knows, active or not, and the bookmarks and subfolders of the active ones, as the server
 * lists them. Fails as the
 * call fails; and where the server's answer is not its three lists, which is no list of bookmarks at all.
 */
export async function readMyActiveBookmarks(ask: Ask): Promise<ActiveBookmarks> {
  const answered = await ask("accessGroupBookmarkMgr", "GetMyActiveBookmarks", []);
  if (!Array.isArray(answered) || answered.length !== 3) {
    throw new Error("Your bookmarks could not be read (the server did not answer with its three lists).");
  }
  return decodeActiveBookmarks(answered);
}

/**
 * The folder `folderID` as the server has it now (bookmarkSvc.GetBookmarkFolder with refresh, 517 to 522:
 * accessGroupBookmarkMgr.GetFolderInfo(folderID)), which Edit Folder asks before its window opens (bookmarksPanel.py
 * EditACLFolder, 428 to 433). Fails as the call fails, and where the answer is no folder.
 */
export async function readFolderInfo(ask: Ask, folderID: number): Promise<BookmarkFolder> {
  const folder = decodeFolderInfo(await ask("accessGroupBookmarkMgr", "GetFolderInfo", [folderID]));
  if (folder === null) {
    throw new Error("That folder could not be read.");
  }
  return folder;
}

/**
 * The folders the pilot may administer, known to it or not (bookmarkSvc.SearchFoldersWithAdminAccess, 714 to 717:
 * accessGroupBookmarkMgr.SearchFoldersWithAdminAccess(), by name and with nothing), for the Locations window's Folders
 * with Admin Access (bookmarksPanel.py GetAdminFolders, 606 to 637). Fails as the call fails.
 */
export async function readFoldersWithAdminAccess(ask: Ask): Promise<readonly BookmarkFolder[]> {
  return decodeFolderList(await ask("accessGroupBookmarkMgr", "SearchFoldersWithAdminAccess", []));
}

/**
 * The pilot's access lists (accessGroupsController.GetMyGroups, 102 to 109: ownerGroupManager.GetMyGroups(), by name
 * and with nothing), which the folder window offers a shared folder's four access levels from
 * (bookmarkContainerWindow.py GetAccessGroups, 134 to 136). Fails as the call fails.
 */
export async function readMyAccessGroups(ask: Ask): Promise<readonly AccessGroup[]> {
  return decodeAccessGroups(await ask("ownerGroupManager", "GetMyGroups", []));
}

/**
 * An access list that is none of the pilot's, by its number (accessGroupsController.GetGroupInfoFromID with
 * fetchToServer, 173 to 186: ownerGroupManager.GetGroup(groupID)), for its name. Answers null where the server has none
 * the pilot may see. Fails as the call fails.
 */
export async function readAccessGroup(ask: Ask, groupID: number): Promise<AccessGroup | null> {
  return decodeAccessGroup(await ask("ownerGroupManager", "GetGroup", [groupID]));
}
