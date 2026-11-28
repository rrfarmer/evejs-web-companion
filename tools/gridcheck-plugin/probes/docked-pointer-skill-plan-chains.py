"""Read the installed skill plan pointer chains (uniqueNameChains.GetSkillPlanPre) and the fixed Skills chain."""
from uihighlighting import uniqueNameChains
import eve.client.script.ui.shared.pointerTool.pointerToolConst as pConst
pre = uniqueNameChains.GetSkillPlanPre()
fixed = {}
for name in (pConst.UNIQUE_NAME_SKILL_PLANS_CERTIFIED_TAB, pConst.UNIQUE_NAME_SKILL_PLANS_TAB):
    fixed[name] = uniqueNameChains.preByUniqueName.get(name)
chains = {}
for name in sorted(pre.keys()):
    if name.startswith('unique_ui_skill_plan_') or name.startswith('unique_ui_skill_career_') or name.startswith('unique_ui_skill_faction_'):
        chains[name] = uniqueNameChains.FindChainForUniqueName(name)
result = dict(parents=dict((str(k), str(v)) for k, v in pre.items()), fixed=fixed,
              certifiedTab=pConst.UNIQUE_NAME_SKILL_PLANS_CERTIFIED_TAB, plansTab=pConst.UNIQUE_NAME_SKILL_PLANS_TAB,
              sampleChains=dict((k, chains[k]) for k in list(chains)[:4]))
