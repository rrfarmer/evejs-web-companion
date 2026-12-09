"""Measure both saved sleeve decals and their native body atlas textures."""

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
        for _ in range(180):
            context = window.previewContainer.context
            character = getattr(context, 'character', None)
            if character and getattr(context, 'boundingBox', None):
                layers = character.doll.buildDataManager.GetModifiersAsList()
                arms = [layer for layer in layers if layer.GetResPath().lower().startswith(('tattoo/armleft/', 'tattoo/armright/'))]
                targets = [layer.mapD.get('body') for layer in arms]
                if len(targets) == 2 and all(target and getattr(target, 'wrappedRenderTarget', None)
                                             and target.isGood for target in targets):
                    break
            blue.pyos.synchro.SleepWallclock(200)
        else:
            raise RuntimeError('No baked sleeve tattoo textures')

        result = []
        for layer, target in zip(arms, targets):
            fd, path = tempfile.mkstemp(prefix='gridcheck-arm-tattoo-', suffix='.png')
            os.close(fd)
            bitmap = trinity.Tr2HostBitmap(target.wrappedRenderTarget)
            bitmap.Save(path)
            with open(path, 'rb') as data:
                sha = hashlib.sha256(data.read()).hexdigest()
            decal = layer.decalData
            result.append(dict(style=layer.GetResPath(), weight=layer.weight, colorize=bool(layer.colorize),
                               texture=decal.texturePath, mask=decal.maskPath, ypr=decal.GetYPR(),
                               position=decal.GetPositionAndScale(), options=decal.GetOptions(),
                               dimensions=decal.GetDimensions(), atlas=dict(path=path, sha256=sha,
                                                                           width=bitmap.width, height=bitmap.height)))
        return dict(pilot=session.charid, station=session.stationid, tattoos=result)
    finally:
        PreviewCharacterWnd.CloseIfOpen()


result = measure()
