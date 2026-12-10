"""Capture the positional warp payload for a disposable Arnon operation."""

import blue
from binascii import hexlify
from uuid import UUID
from ballparkCommon.parkhelpers.warpSubjects import WarpSubjects
from evedungeons.common.instance_identifier import DungeonInstanceIdentifier

activity = UUID('14830000-0000-4000-8000-000000000004')
identifier = DungeonInstanceIdentifier.create_external_activity_instance_id(activity)
encoded = blue.marshal.Save((WarpSubjects.EXTERNAL_DUNGEON, identifier))
subject, target = blue.marshal.Load(encoded)
result = dict(character=session.charid, station=session.stationid or session.structureid,
              solarSystem=session.solarsystemid2, subject=subject,
              instanceType=type(target).__module__ + '.' + type(target).__name__,
              externalActivity=target.is_external_activity,
              activity=target.external_activity_id.hex, wire=hexlify(encoded))
