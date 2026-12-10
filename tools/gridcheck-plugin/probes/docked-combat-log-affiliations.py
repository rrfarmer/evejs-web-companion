"""Read the native Combat Log affiliation labels and their ticker inputs."""
from eve.client.script.ui.control.entries.kill_mail import KillMail
from utillib import KeyVal

corporations = (1000043, 1000125)
projected_alliance = 99009999
without_ticker = 99009998
owners = cfg.eveowners
short_names = cfg.allianceshortnames
if any(owners.GetIfExists(owner_id) is not None for owner_id in (projected_alliance, without_ticker)):
    raise RuntimeError('The projected alliance IDs must be unused')

owner_names = {
    projected_alliance: KeyVal(name='Combat Log Reference Alliance'),
    without_ticker: KeyVal(name='Untickered Reference Alliance'),
}


class RowsWithProjection(object):
    def __init__(self, rows, projected):
        self.rows = rows
        self.projected = projected

    def Get(self, key):
        if key in self.projected:
            return self.projected[key]
        if isinstance(self.rows, dict):
            return self.rows[key]
        return self.rows.Get(key)


labels = []
try:
    cfg.eveowners = RowsWithProjection(owners, owner_names)
    cfg.allianceshortnames = RowsWithProjection({},
        {projected_alliance: KeyVal(shortName='CLR')})
    for corp, alliance in ((corporations[0], None), (None, projected_alliance),
                           (corporations[1], projected_alliance), (corporations[0], without_ticker),
                           (None, None)):
        labels.append(dict(corporation=corp, alliance=alliance,
                           text=KillMail._GetCorpAndOrAllianceText.im_func(None, corp, alliance)))
finally:
    cfg.eveowners = owners
    cfg.allianceshortnames = short_names

result = dict(station=session.stationid, rows=labels,
              liveCorporations=[dict(id=corp, name=owners.Get(corp).name, ticker=cfg.corptickernames.Get(corp).tickerName)
                                for corp in corporations])
