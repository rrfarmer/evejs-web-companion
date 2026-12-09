"""Read scar texture inputs from both saved Kill Report portrait previews."""
import blue
import trinity
from eve.client.script.ui.shared.portraitWindow.portraitWindow import PortraitWindow
from eve.client.script.ui.shared.preview import PreviewCharacterWnd


def texture_formats(maps):
    resources = {name: blue.resMan.GetResource(path) for name, path in maps.iteritems()}
    for _ in range(40):
        if all(res and res.isPrepared for res in resources.itervalues()):
            return {name: dict(format=int(res.format), luminanceAlpha=res.format == trinity.PIXEL_FORMAT.R8G8_UNORM)
                    for name, res in resources.iteritems()}
        blue.pyos.synchro.SleepWallclock(100)
    raise RuntimeError('Native scar textures did not load')


def read_preview(character_id):
    dna = sm.RemoteSvc('paperDollServer').GetPaperDollData(character_id)
    if not dna:
        raise RuntimeError('No saved preview DNA for %s' % character_id)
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
        layers = [dict(path=part.GetResPath(), weight=part.weight, diffuse=dict(part.mapD), twist=dict(part.mapTN), specular=dict(part.mapSRG))
                  for part in manager.GetModifiersAsList() if part.GetResPath().lower().startswith('makeup/scarring/')]
        for layer in layers:
            layer['textures'] = texture_formats({'twist': layer['twist']['head'], 'specular': layer['specular']['head']})
        return dict(character=character_id, modifiers=[list(row) for row in dna.modifiers], layers=layers)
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
    return dict(pilot=session.charid, station=session.stationid, scarring=read_preview(140000001), control=read_preview(140000004))


result = observe()
