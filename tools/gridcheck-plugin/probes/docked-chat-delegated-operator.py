"""Read native roster moderation actions in a joined player room.

Pass room, owner and participant using Gridcheck --vars.
"""
from eveservices.xmppchat import GetChatService
from xmppchatclient.xmppchannelmenu import XmppChannelMenu

chat = GetChatService()
if not room.startswith('player_') or not session.stationid or not chat.IsJoined(room):
    raise RuntimeError('Join the player room while docked before observing its roster')
roles = chat.memberRolesByChannels[room]
members = chat.groupChatWindows[room].GetMembers()


def actions_for(pilot):
    return [invoke.__name__ for _, submenu in XmppChannelMenu(room, pilot)
            if isinstance(submenu, list) for _, invoke in submenu]


result = dict(actor=session.charid, station=session.stationid, room=room,
              actorOperator=chat.IsOperator(room, session.charid),
              occupants=[dict(id=pilot, present=pilot in members, role=roles.get(pilot))
                         for pilot in (owner, session.charid, participant)],
              actorActions=actions_for(session.charid), ownerActions=actions_for(owner),
              participantActions=actions_for(participant))
