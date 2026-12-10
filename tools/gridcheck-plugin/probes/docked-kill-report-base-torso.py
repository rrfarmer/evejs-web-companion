"""Measure native Full Body geometry when a saved outfit has no upper garment."""
import blue
from eve.client.script.ui.shared.killReport import KillReportWnd
from eve.client.script.ui.shared.portraitWindow.portraitWindow import PortraitWindow
from eve.client.script.ui.shared.preview import PreviewCharacterWnd

if session.charid != 140000003 or session.stationid != 60012607:
    raise RuntimeError('Expected the disposable Arnon observer')
reports = {row.killID: row for row in sm.RemoteSvc('charMgr').GetRecentShipKillsAndLosses(25, None)}
samples = []
for kill_id, victim, model in ((28, 140000001, 'female'), (34, 140000002, 'male')):
    row = reports.get(kill_id)
    if not row or row.victimCharacterID != victim:
        raise RuntimeError('Missing Combat Log victim %s' % kill_id)
    saved = sm.RemoteSvc('paperDollServer').GetPaperDollData(victim)
    slots = [mod.modifierLocationID for mod in saved.modifiers]
    if 26 in slots or 25 not in slots:
        raise RuntimeError('Expected a saved trousers without a shirt')
    try:
        report = KillReportWnd.Open(windowID='KillReportWnd', killmail=row)
        report.OpenPortrait(victim)
        portrait = PortraitWindow.GetIfOpen()
        if not portrait or portrait.charID != victim:
            raise RuntimeError('Expected victim portrait')
        portrait.SwitchToFullBody()
        for attempt in xrange(120):
            preview = PreviewCharacterWnd.GetIfOpen()
            context = preview and preview.previewContainer.context
            if context and context.charID == victim and getattr(context, 'boundingBox', None):
                break
            blue.pyos.synchro.SleepWallclock(200)
        else:
            raise RuntimeError('Full Body preview did not finish')
        rendered = list(context.character.visualModel.meshes)
        torso = []
        underwear = []
        for modifier in context.character.doll.buildDataManager.GetModifiersAsList(showHidden=True):
            path = modifier.GetResPath().lower()
            if path == 'topinner/torso_nude' or path.startswith('dependants/sleeves'):
                geometry = [modifier.meshGeometryResPaths.get(mesh.name, mesh.geometryResPath) for mesh in modifier.meshes]
                meshes = [dict(index=mesh.meshIndex, opaque=len(mesh.opaqueAreas),
                               transparent=len(mesh.transparentAreas), decal=len(mesh.decalAreas))
                          for mesh in modifier.meshes if mesh in rendered]
                torso.append(dict(path=path, geometry=geometry, meshes=meshes, weight=modifier.weight))
            elif path.startswith('topunderwear/'):
                underwear.append(dict(path=path, weight=modifier.weight, colors=modifier.colorizeData,
                                      diffuse=modifier.mapL.get('body'), zones=modifier.mapZ.get('body'),
                                      normal=modifier.mapN.get('body')))
        samples.append(dict(killID=kill_id, victim=victim, model=model, slots=slots, torso=torso, underwear=underwear))
    finally:
        PreviewCharacterWnd.CloseIfOpen()
        PortraitWindow.CloseIfOpen()
        KillReportWnd.CloseIfOpen('KillReportWnd')
result = dict(pilot=session.charid, station=session.stationid, samples=samples)
