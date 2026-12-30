/** Local info bubble icons used by the Ships tab in Station Services. */
export function shipTraitIcon(name: string): string {
  const folder = name === "explorer" ? "career_icons" : "category_icons";
  return `/client-res/ui/texture/eveicon/${folder}/${name}_16px.png`;
}
