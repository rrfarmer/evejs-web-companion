import type { AppFlow } from "../app/flow.ts";
import { plainText } from "../bridge/clientWords.ts";
import type { ContactScope, NamedAddressBook } from "../bridge/contacts.ts";
import type { ContextEntry } from "../play/contextMenu.ts";
import type { ClientStore } from "../store/clientStore.ts";

/** An owner's menu opens the existing address-book management or removal dialog. */
export interface ContactAction {
  readonly kind: "manage" | "remove";
  readonly ownerID: number;
  readonly name: string;
  readonly book: NamedAddressBook;
}

export type ScopedContactAction = ContactAction & { scope: ContactScope };

const labels = {
  contact: [
    ["UI/PeopleAndPlaces/AddContact", "Add Contact"], ["UI/PeopleAndPlaces/EditContact", "Edit Contact"],
    ["UI/PeopleAndPlaces/RemoveContact", "Remove Contact"],
  ],
  corpcontact: [
    ["UI/PeopleAndPlaces/AddCorpContact", "Add Corporation Contact"], ["UI/PeopleAndPlaces/EditCorpContact", "Edit Corporation Contact"],
    ["UI/PeopleAndPlaces/RemoveCorpContact", "Remove Corporation Contact"],
  ],
  alliancecontact: [
    ["UI/PeopleAndPlaces/AddAllianceContact", "Add Alliance Contact"], ["UI/PeopleAndPlaces/EditAllianceContact", "Edit Alliance Contact"],
    ["UI/PeopleAndPlaces/RemoveAllianceContact", "Remove Alliance Contact"],
  ],
} as const;

export const ownerContactMenuWords = Object.values(labels).flatMap(scope => scope.map(([path]) => path));

export async function ownerContactMenuEntries(store: ClientStore, flow: AppFlow, ownerID: number, name: string,
  open: (action: ScopedContactAction) => void,
): Promise<ContextEntry[]> {
  const online = store.station.get().online;
  const scopes: ContactScope[] = ["contact"];
  if ((BigInt(online?.corpRole ?? "0") & (1n | 17179869184n)) !== 0n) {
    scopes.push("corpcontact");
    if (online?.allianceID && await flow.saveForAllianceOffered().catch(() => false)) scopes.push("alliancecontact");
  }
  const books = await Promise.all(scopes.map(async scope => ({ scope, book: await flow.addressBook(scope).catch(() => null) })));
  const words = store.words.get().templates;
  return books.flatMap(({ scope, book }) => {
    if (!book) return [];
    const entry = ([path, fallback]: readonly [string, string], kind: ContactAction["kind"]): ContextEntry => ({
      path, label: plainText(words[path] ?? "") || fallback, run: () => open({ kind, ownerID, name, book, scope }),
    });
    const [add, edit, remove] = labels[scope];
    return book.contacts.some(contact => contact.contactID === ownerID)
      ? [entry(edit, "manage"), entry(remove, "remove")] : [entry(add, "manage")];
  });
}
