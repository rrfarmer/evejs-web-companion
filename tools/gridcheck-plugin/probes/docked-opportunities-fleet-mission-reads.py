"""Read the mission journal and objectives through the native bound agent."""
import localization


def observe():
    if session.charid != 140000006 or session.stationid != 60000457:
        raise RuntimeError('Expected the staged docked mission pilot')
    agent = sm.GetService('agents').GetAgentMoniker(3017115)

    def read(owner):
        journal = agent.GetMissionJournalInfo(owner, None)
        objectives = (agent.GetMissionObjectiveInfo(charID=owner, ignoreLocateCheck=True) if owner is not None
                      else agent.GetMissionObjectiveInfo(ignoreLocateCheck=True))
        return dict(journal=journal.get('contentID') if journal else None,
                    journalState=journal.get('missionState') if journal else None,
                    objectives=objectives.get('contentID') if objectives else None,
                    objectiveState=objectives.get('missionState') if objectives else None,
                    objectiveCount=len(objectives.get('objectives') or []) if objectives else 0)

    return dict(pilot=session.charid, station=session.stationid, language=localization.util.GetLanguageID(),
                fleetID=session.fleetid, own=read(None), peer=read(140000003), outsider=read(140000001))


result = observe()
