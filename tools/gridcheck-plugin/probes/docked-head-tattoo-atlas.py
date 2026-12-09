"""Measure the baked texture for the saved head tattoo on the disposable Arnon pilot."""

import hashlib
import os
import tempfile

import blue
import trinity
from eve.client.script.ui.shared.preview import PreviewCharacterWnd


def measure():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the disposable Arnon portrait fixture')
    window = PreviewCharacterWnd.Open(charID=session.charid)
    try:
        for _ in range(135):
            context = window.previewContainer.context
            character = getattr(context, 'character', None)
            if character and getattr(context, 'boundingBox', None):
                layers = character.doll.buildDataManager.GetModifiersAsList()
                tattoo = next((layer for layer in layers if layer.GetResPath().lower().startswith('tattoo/head/')), None)
                baked = tattoo and tattoo.mapD.get('head')
                if baked and getattr(baked, 'wrappedRenderTarget', None) and baked.isGood:
                    break
            blue.pyos.synchro.SleepWallclock(200)
        else:
            raise RuntimeError('No native baked head tattoo texture')
        fd, path = tempfile.mkstemp(prefix='gridcheck-head-tattoo-', suffix='.png')
        os.close(fd)
        bitmap = trinity.Tr2HostBitmap(baked.wrappedRenderTarget)
        bitmap.Save(path)
        with open(path, 'rb') as data:
            sha = hashlib.sha256(data.read()).hexdigest()
        decal = tattoo.decalData
        return dict(pilot=session.charid, station=session.stationid, style=tattoo.GetResPath(),
                    palette=list(tattoo.colorizeData), weight=tattoo.weight, gloss=list(tattoo.specularColorData),
                    atlas=dict(path=path, sha256=sha, width=bitmap.width, height=bitmap.height),
                    texture=decal.texturePath, mask=decal.maskPath)
    finally:
        PreviewCharacterWnd.CloseIfOpen()


result = measure()
