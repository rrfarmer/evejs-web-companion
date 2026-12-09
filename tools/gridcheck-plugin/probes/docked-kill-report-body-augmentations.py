"""Inspect the body augmentation layers with and without a saved face augmentation of two saved Combat Log appearances."""
import blue
from eve.client.script.ui.shared.portraitWindow.portraitWindow import PortraitWindow
from eve.client.script.ui.shared.preview import PreviewCharacterWnd


def read_preview(character_id):
    dna = sm.RemoteSvc('paperDollServer').GetPaperDollData(character_id)
    if not dna:
        raise RuntimeError('No saved preview DNA')
    portrait = PortraitWindow.Open(charID=character_id)
    try:
        portrait.SwitchToFullBody()
        for _ in range(60):
            window = PreviewCharacterWnd.GetIfOpen()
            context = window and window.previewContainer.context
            if context and context.character is not None and getattr(context, 'boundingBox', None):
                break
            blue.pyos.synchro.SleepWallclock(200)
        else:
            raise RuntimeError('No completed native character preview')
        manager = context.character.doll.buildDataManager
        parts = manager.GetSortedModifiers()
        layers = [dict(path=part.GetResPath(), weight=part.weight, colorize=bool(part.colorize),
                       variation=part.currentVariation, occludes=list(part.metaData.occludesModifiers),
                       color=list(part.colorizeData), specularColor=list(part.specularColorData),
                       diffuse=dict(part.mapD), luminance=dict(part.mapL), zones=dict(part.mapZ),
                       normal=dict(part.mapN), maskedNormal=dict(part.mapMN), twist=dict(part.mapTN), specular=dict(part.mapSRG),
                       meshes=[mesh.name for mesh in part.meshes])
                  for part in parts if part.GetResPath().lower().startswith(('makeup/augmentations/', 'makeup/bodyaugmentations/'))]
        return dict(character=character_id, modifiers=[list(row) for row in dna.modifiers], layers=layers)
    finally:
        PreviewCharacterWnd.CloseIfOpen()
        PortraitWindow.CloseIfOpen()


def observe():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the disposable native Arnon portrait fixture')
    recent = sm.RemoteSvc('charMgr').GetRecentShipKillsAndLosses(25, None)
    victims = (140000001, 140000005, 140000004)
    if not set(victims).issubset(row.victimCharacterID for row in recent):
        raise RuntimeError('All three victim portraits must be present in the native Combat Log')
    return dict(pilot=session.charid, station=session.stationid,
                saved=read_preview(victims[0]), combined=read_preview(victims[1]), control=read_preview(victims[2]))


result = observe()
