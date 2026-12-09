"""Read saved and default eyelashes in the live full-body Combat Log preview."""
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
        layers = [dict(path=part.GetResPath(), weight=part.weight, colorize=bool(part.colorize),
                       colors=list(part.colorizeData), diffuse=dict(part.mapD), luminance=dict(part.mapL),
                       zones=dict(part.mapZ), specular=dict(part.mapSRG))
                  for part in manager.GetModifiersAsList() if part.GetResPath().lower().startswith('makeup/eyelashes/')]
        meshes = []
        for mesh in manager.GetMeshes():
            for area in getattr(mesh, 'transparentAreas', ()):
                effect = getattr(area, 'effect', None)
                if effect and 'eyelash' in effect.name.lower():
                    meshes.append(dict(mesh=mesh.name, effect=effect.name))
        return dict(character=character_id, modifiers=[list(row) for row in dna.modifiers], layers=layers, meshes=meshes)
    finally:
        PreviewCharacterWnd.CloseIfOpen()
        PortraitWindow.CloseIfOpen()


def observe():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the disposable native Arnon portrait fixture')
    recent = sm.RemoteSvc('charMgr').GetRecentShipKillsAndLosses(25, None)
    seen = set(row.victimCharacterID for row in recent)
    if not set((140000001, 140000004)).issubset(seen):
        raise RuntimeError('Both victim portraits must be present in the native Combat Log')
    return dict(pilot=session.charid, station=session.stationid,
                saved=read_preview(140000001), default=read_preview(140000004))


result = observe()
