"""Compare native first-party SKIN materials on assembled strategic cruisers."""
import blue
from eve.client.script.ui.shared.preview import PreviewWnd, gfxutils


CASES = (
    (29984, 45843, {954: 45590, 956: 45601, 957: 45613, 958: 45625}),
    (29986, 42575, {954: 45587, 956: 45598, 957: 45610, 958: 45622}),
    (29988, 42176, {954: 45593, 956: 45604, 957: 45616, 958: 45628}),
    (29990, 45964, {954: 45596, 956: 45607, 957: 45619, 958: 45631}),
)


def settled(wnd, type_id, selected, skin_id=None):
    for attempt in xrange(150):
        container = wnd.previewContainer
        context = container.context
        if (getattr(context, 'typeID', None) == type_id and
                context.subsystems == selected and
                getattr(context.skin, 'skinID', None) == skin_id and context.alive):
            mesh = next(model.mesh for model in container.sceneContainer.scene.objects
                        if getattr(model, 'mesh', None) is not None)
            areas = []
            for area in mesh.opaqueAreas:
                effect = area.effect
                if effect is not None:
                    maps = dict((res.name, res.resourcePath) for res in effect.resources
                                if getattr(res, 'resourcePath', None))
                    areas.append(dict(index=area.index, effect=effect.effectFilePath, textures=maps))
            return dict(geometry=mesh.geometryResPath, areas=areas)
        blue.synchro.SleepWallclock(100)
    raise RuntimeError('Preview did not settle for %s / %s' % (type_id, skin_id))


def observe():
    results = []
    try:
        for type_id, license_id, subsystems in CASES:
            wnd = PreviewWnd.Open(typeID=type_id)
            wnd._PreviewType(type_id, subsystems, None, False)
            stock = settled(wnd, type_id, subsystems)
            skin = sm.GetService('cosmeticsSvc').GetSkinByLicenseType(license_id)
            wnd.previewContainer.PreviewSkin(license_id, subsystems=subsystems, otherTypeID=type_id)
            painted = settled(wnd, type_id, subsystems, skin.skinID)
            dna = gfxutils.BuildSOFDNAFromTypeID(type_id, materialSetID=skin.materialSetID,
                                                multiHullTypeIDList=subsystems.values())
            wnd.previewContainer.PreviewShipEntity(type_id, subsystems=subsystems)
            restored = settled(wnd, type_id, subsystems)
            results.append(dict(typeID=type_id, skinID=skin.skinID, materialSetID=skin.materialSetID,
                                dna=dna, stock=stock, painted=painted, restored=restored))
            wnd.Close()
    finally:
        PreviewWnd.CloseIfOpen()
    return dict(station=session.stationid, hulls=results)


result = observe()
