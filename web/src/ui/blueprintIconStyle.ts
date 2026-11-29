// evePhotosvc.GetIconByType's blueprint style for a type (3698585): a categoryBlueprint (9) type is BP_REACTION when
// its group is one of industry.const.REACTION_GROUPS (inventorycommon.const: groupCompositeReactionFormulas 1888,
// groupPolymerReactionFormulas 1889, groupBiochemicalReactionFormulas 1890, groupMolecularForgedReactionFormulas 4097),
// BP_COPY where the icon is asked as a copy (an inventory item's IsBlueprintCopy: singleton singletonBlueprintCopy 2),
// else BP_ORIGINAL; any other type is no blueprint (null) and keeps its plain icon. (categoryAncientRelic's BP_RELIC is
// not drawn: the page has no relic to check it by.)

const CATEGORY_BLUEPRINT = 9;
const REACTION_GROUPS: ReadonlySet<number> = new Set([1888, 1889, 1890, 4097]);

export function blueprintIconStyle(
  categoryID: number | null | undefined,
  groupID: number | null | undefined,
  copy: boolean,
): "original" | "copy" | "reaction" | null {
  if (categoryID !== CATEGORY_BLUEPRINT) return null;
  if (groupID != null && REACTION_GROUPS.has(groupID)) return "reaction";
  return copy ? "copy" : "original";
}
