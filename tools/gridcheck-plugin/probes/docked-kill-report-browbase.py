"""Inspect the eyebrow-base dependencies of two saved Combat Log appearances."""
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
        parts = manager.GetModifiersAsList()
        layers = [dict(path=part.GetResPath(), weight=part.weight, luminance=dict(part.mapL),
                       diffuse=dict(part.mapD), zones=dict(part.mapZ),
                       meshes=[dict(name=mesh.name,
                                    geometry=part.meshGeometryResPaths.get(mesh.name, ""),
                                    transparent=[area.effect.name for area in mesh.transparentAreas if area.effect])
                               for mesh in part.meshes])
                  for part in parts if 'brow' in part.GetResPath().lower()]
        return dict(character=character_id, modifiers=[list(row) for row in dna.modifiers],
                    head=[part.GetResPath() for part in parts if part.GetResPath().lower().startswith('head/')],
                    layers=layers)
    finally:
        PreviewCharacterWnd.CloseIfOpen()
        PortraitWindow.CloseIfOpen()


def observe():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the disposable native Arnon portrait fixture')
    recent = sm.RemoteSvc('charMgr').GetRecentShipKillsAndLosses(25, None)
    victims = (140000001, 140000004)
    if not set(victims).issubset(row.victimCharacterID for row in recent):
        raise RuntimeError('Both victim portraits must be present in the native Combat Log')
    return dict(pilot=session.charid, station=session.stationid,
                saved=read_preview(victims[0]), control=read_preview(victims[1]))


result = observe()
