import { containerFlagLabel } from "../bridge/containerContents.ts";
import type { ContractItemRow } from "../store/types.ts";

type ListWord = (label: string, fallback: string, args?: Record<string, string | number>) => string;

export const ITEM_LIST_WORDS = ["UI/Contracts/ContractsWindow/YouWillGet", "UI/Contracts/ContractsWindow/BuyerWillGet",
  "UI/Contracts/ContractsWindow/YouWillPay", "UI/Contracts/ContractsWindow/BuyerWillPay", "UI/Contracts/ContractsWindow/BorrowedItems",
  "UI/Contracts/ContractsWindow/Name", "UI/Inventory/ItemQuantityShort", "UI/Common/Type", "UI/Common/Category", "UI/Common/Details",
  "UI/VirtualGoodsStore/BlueprintCopy", "UI/VirtualGoodsStore/OriginalBlueprint", "UI/Contracts/ContractsService/BlueprintCopy",
  "UI/Contracts/ContractsService/BlueprintOriginal", "UI/Contracts/ContractsService/NameXQuantity", "UI/Contracts/ContractEntry/CategoryAndGroup"];

export function contractItemDetails(item: ContractItemRow, finished: boolean, blueprint: boolean, listWord: ListWord): string {
  if (!blueprint) {
    const flag = item.flagID ? containerFlagLabel(item.flagID) : undefined;
    return flag ? listWord(flag[0], flag[1]) : "";
  }
  const me = item.materialLevel ?? 0, te = item.productivityLevel ?? 0;
  if (item.copy) {
    return finished ? listWord("UI/Contracts/ContractsService/BlueprintCopy", "Blueprint Copy")
      : listWord("UI/VirtualGoodsStore/BlueprintCopy", `Blueprint Copy (${item.licensedProductionRunsRemaining ?? 0} runs, ME ${me}, TE ${te})`,
        { runs: item.licensedProductionRunsRemaining ?? 0, materialLevel: me, productivityLevel: te });
  }
  return finished ? listWord("UI/Contracts/ContractsService/BlueprintOriginal", "Original")
    : listWord("UI/VirtualGoodsStore/OriginalBlueprint", `Original (ME ${me}, TE ${te})`, { materialLevel: me, productivityLevel: te });
}

export function contractDamageText(item: ContractItemRow, hp: number | null, listWord: ListWord): string {
  const percent = hp && item.damage ? Math.trunc(item.damage / hp * 100) : 0;
  return percent > 0 ? listWord("UI/Contracts/ContractsService/PercentDamaged", `${percent}% damaged`, { percent }) : "";
}

export function shortDateTime(filetime: bigint | null): string {
  if (filetime === null) return "";
  const ms = Number(filetime / 10000n - 11644473600000n);
  if (!Number.isFinite(ms) || ms <= 0) return "";
  const d = new Date(ms), p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}.${p(d.getUTCMonth() + 1)}.${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

// InsertItemList's order: each item with no parent, then the items whose parentID is its itemID; then any child
// whose parent is not in the list. A child row is at sublevel 1 (Item entry: 16 px in, its label after a space).
export const orderedContractItems = (items: readonly ContractItemRow[]): { item: ContractItemRow; sublevel: number }[] => {
  const parents = items.filter((item) => !item.parentID), children = items.filter((item) => item.parentID);
  const out: { item: ContractItemRow; sublevel: number }[] = [];
  for (const parent of parents) {
    out.push({ item: parent, sublevel: 0 });
    for (const child of children) if (parent.itemID !== undefined && child.parentID === parent.itemID) out.push({ item: child, sublevel: 1 });
  }
  for (const child of children) if (!out.some((row) => row.item === child)) out.push({ item: child, sublevel: 1 });
  return out;
};
