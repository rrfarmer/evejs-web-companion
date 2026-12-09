"""Read the native storyline cargo and the label's integer and fractional forms."""
import localization
import re
from eve.client.script.ui.station.agents.agentDialogueUtil import GetMissionDetailsWindowHTML


def observe():
    agent_id = 3017115
    if not session.stationid:
        raise RuntimeError('Start docked at a station')
    mission = sm.GetService('agents').GetMissionInfo(agent_id)
    if not mission or mission['missionNameID'] != 58355:
        raise RuntimeError('Start with Materials For War Preparation')
    cargo = next(data[-1] for kind, data in mission['objectives']['objectives'] if kind == 'fetch')
    quantity_and_item = localization.GetByLabel('UI/Common/QuantityAndItem', quantity=cargo['quantity'], item=cargo['typeID'])
    label = 'UI/Agents/StandardMission/CargoDescriptionWithSize'

    def volume_text(value):
        html = localization.GetByLabel(label, cargoDescription=quantity_and_item, size=value)
        return re.sub(r'<[^>]*>', '', html)

    mission_html = GetMissionDetailsWindowHTML(mission, agent_id)
    volume = cargo['volume']
    actual = volume_text(volume)
    if actual not in re.sub(r'<[^>]*>', '', mission_html):
        raise RuntimeError('Cargo label does not match the live Journal')
    return dict(pilot=session.charid, station=session.stationid, language=localization.util.GetLanguageID(),
                typeID=cargo['typeID'], quantity=cargo['quantity'], volume=volume, volumeType=type(volume).__name__,
                actual=actual, whole=volume_text(100), wholeReal=volume_text(100.0), fractional=volume_text(100.25))


result = observe()
