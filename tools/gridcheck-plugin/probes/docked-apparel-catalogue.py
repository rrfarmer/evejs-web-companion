"""Audit the native apparel item catalogue and selected Preview resources."""
import blue
import evetypes
import hashlib
from eve.client.script.paperDoll.paperDollImpl import Factory
from eve.client.script.ui.shared.preview import GetPaperDollResource
from eve.common.script.sys.eveCfg import IsPreviewable

resources = {}
placeholders = 0
for row in cfg.paperdollResources:
    if row.typeID == -1:
        placeholders += 1
    if row.typeID is not None and row.typeID > 0:
        if row.typeID not in resources or row.resGender is None:
            resources[row.typeID] = row

entries = ['%s|%s|%s' % (type_id, row.resGender, row.resPath.lower())
           for type_id, row in sorted(resources.items())]
factory = Factory()
rows = []
for type_id in (4088, 4055, -1, 34075, 34078):
    row = GetPaperDollResource(type_id) if type_id > 0 else None
    exists = evetypes.Exists(type_id)
    entry = dict(typeID=type_id, exists=exists, path=row.resPath if row else None)
    if exists:
        entry.update(title=evetypes.GetName(type_id), previewable=IsPreviewable(type_id))
        if row is not None and row.resGender == 0:
            path = row.resPath.lower()
            uri = 'res:/graphics/character/female/paperdoll/' + path
            entry['resourceExists'] = blue.paths.exists(uri)
            item = factory.GetItemType(row.resPath, gender='female')
            entry['resolved'] = item[0] if item else None
    rows.append(entry)
result = dict(station=session.stationid, count=len(entries), placeholders=placeholders,
              digest=hashlib.sha256('\n'.join(entries).encode('utf-8')).hexdigest(), rows=rows)
