// Low-detail modular hangar placements from SOF layouts. Keep the parent-relative transforms so the browser can
// place a ship at the same transform as its assembled dock.
export function hangarLayout(sof, graphic) {
  const names = graphic.sofLayout;
  if (!names?.some(name => /^upwell_(?:hangar|capitalhangar)/.test(name))) return null;
  const layouts = new Map(sof.data.layout.map(layout => [layout.name, layout]));
  const transforms = (hull, name) => sof.hulls.get(hull)?.locatorSets?.find(set => set.name === name)?.locators ?? [];
  const pose = ({ position, rotation, scaling }) => [position ?? [0, 0, 0], rotation ?? [0, 0, 0, 1], scaling ?? [1, 1, 1]];
  const parts = (hull, layoutNames) => layoutNames.flatMap(layoutName =>
    (layouts.get(layoutName)?.placements ?? []).flatMap(placement => {
      const { descriptor, distributionConditions, locatorSetName, name } = placement;
      // (a graphic-settings condition is kept as the part's display filters - EveSOF's GRAPHIC_SETTING_MAP: 0 low shader
      // quality only, 1 low or medium, 2 medium, 3 medium or high, 4 high, 5 all - the page builds the parts of its own
      // quality: the small docks are mgenh_mh01 with their dock effects at medium and high, mgenh_mh01_simple at low)
      if (!descriptor?.hull || distributionConditions?.some(condition =>
        condition.type !== "EveSOFDataHullExtensionPlacementDistributionMapGraphicSettings")) return [];
      const display = (distributionConditions ?? []).map(condition => condition.displayFilter ?? 5);
      const children = descriptor.layout ? parts(descriptor.hull, [descriptor.layout]) : [];
      return transforms(hull, locatorSetName).map(locator => ({
        name, hull: descriptor.hull, pose: pose(locator),
        ...(display.length && { display }),
        ...(placement.isInstanced !== false && { background: true }),
        ...(children.length ? { children } : {}),
      }));
    }));
  const root = graphic.sofHullName;
  const capital = transforms(root, "ship_placement")[0];
  // the locator sets the dock flight reads (ModularHangarShipBehaviour._CreateDocks: exits, camera transition points,
  // the hallway path), as positions in the hangar model
  const pathSets = ["small_dock_exit_points", "medium_dock_exit_points", "small_dock_camera_transition_points",
    "medium_dock_camera_transition_points", "hallway_path"];
  // Each set as the assembled hangar model has it: the root's and every placed part's locators, through the parts'
  // placement transforms (position, rotation, scaling), in the hangar model's frame.
  const rotate = ([x, y, z], [qx, qy, qz, qw]) => {
    const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
    return [x + qw * tx + (qy * tz - qz * ty), y + qw * ty + (qz * tx - qx * tz), z + qw * tz + (qx * ty - qy * tx)];
  };
  const multiply = ([ax, ay, az, aw], [bx, by, bz, bw]) => [
    aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz];
  const apply = (frame, point) => {
    const scaled = point.map((v, i) => v * frame.scale[i]);
    const turned = rotate(scaled, frame.rotation);
    return turned.map((v, i) => v + frame.position[i]);
  };
  const paths = Object.fromEntries(pathSets.map(name => [name, []]));
  const collect = (hull, frame, layoutNames) => {
    for (const name of pathSets) for (const locator of transforms(hull, name)) paths[name].push(apply(frame, locator.position ?? [0, 0, 0]));
    for (const layoutName of layoutNames) for (const placement of layouts.get(layoutName)?.placements ?? []) {
      const { descriptor, distributionConditions, locatorSetName } = placement;
      if (!descriptor?.hull || distributionConditions?.some(condition =>
        condition.type !== "EveSOFDataHullExtensionPlacementDistributionMapGraphicSettings" || condition.displayFilter !== 0)) continue;
      for (const locator of transforms(hull, locatorSetName)) {
        const [position, rotation, scaling] = pose(locator);
        const child = { position: apply(frame, position), rotation: multiply(frame.rotation, rotation), scale: scaling.map((v, i) => v * frame.scale[i]) };
        collect(descriptor.hull, child, descriptor.layout ? [descriptor.layout] : []);
      }
    }
  };
  collect(root, { position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] }, names);
  return { root, parts: parts(root, names), ...(capital ? { capital: pose(capital) } : {}), paths };
}
