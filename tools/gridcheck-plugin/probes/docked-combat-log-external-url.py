"""Read external kill link URLs from installed-client ESI configuration."""
import blue
from eve.common.script.util.esiUtils import GetESIKillmailUrl
from globalConfig.getFunctions import GetESIBaseUrl, GetESITenant
from utillib import KeyVal

when = blue.os.GetWallclockTime() / 10000000 * 10000000
mail = KeyVal(killID=99611, killTime=when, victimCharacterID=140000001,
              finalCharacterID=session.charid, victimShipTypeID=587)
network = sm.GetService('machoNet')
original = network.GetGlobalConfig
live = dict(base=GetESIBaseUrl(network), tenant=GetESITenant(network), url=GetESIKillmailUrl(mail))
base = 'https://combat-report-reference.invalid/pinned'
cases = [('host-only', {'esiBaseUrl': base}),
         ('tenant-only', {'esiTenant': 'dock-preview'}),
         ('both', {'esiBaseUrl': base, 'esiTenant': 'dock-preview'})]
projected = []
try:
    for name, values in cases:
        network.GetGlobalConfig = lambda: values
        projected.append(dict(name=name, values=values, url=GetESIKillmailUrl(mail)))
finally:
    network.GetGlobalConfig = original
result = dict(station=session.stationid, when=str(when), live=live, projected=projected, killID=mail.killID)
