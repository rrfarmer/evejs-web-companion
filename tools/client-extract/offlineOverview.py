"""Read default overview metadata from local data declarations, with no game process.

Run from scripts/flight-assets.js. Only the data nodes below are accepted. Never
import, compile for execution, or run any part of the supplied Python tree.
"""
import ast
import json
from pathlib import Path
import re
import sys


def read_defaults(root):
    park = root / "eve/client/script/parklife"

    def tree(path):
        return ast.parse(path.read_text(encoding="utf-8-sig"), filename=str(path))

    state = tree(park / "state.py")
    tactical = tree(park / "tacticalConst.py")
    # The constants file also contains Python 2 long literals.
    ids = dict((k, int(v)) for k, v in re.findall(
        r"^(group\w+|category\w+)\s*=\s*(\d+)\s*$",
        (root / "inventorycommon/const.py").read_text(encoding="utf-8-sig"), re.M))
    flags = {n.targets[0].id: n.value.value for n in tree(park / "states.py").body
             if isinstance(n, ast.Assign) and isinstance(n.value, ast.Constant)}
    known = {"state": flags, "invConst": ids, "invconst": ids}

    def literal(node):
        if isinstance(node, ast.Constant):
            return node.value
        if isinstance(node, ast.Name):
            return known[node.id]
        if isinstance(node, ast.Attribute):
            return literal(node.value)[node.attr]
        if isinstance(node, ast.Subscript):
            return literal(node.value)[literal(node.slice)]
        if isinstance(node, (ast.List, ast.Set, ast.Tuple)):
            return tuple(literal(n) for n in node.elts)
        if isinstance(node, ast.Dict):
            return {literal(k): literal(v) for k, v in zip(node.keys, node.values)}
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name):
            if node.func.id == "GetByLabel":
                return literal(node.args[0])
            if node.func.id == "StateProperty":
                return tuple(literal(arg) for arg in node.args)
        raise ValueError(f"Unexpected overview declaration on line {node.lineno}")

    def field(module, name):
        for node in ast.walk(module):
            if isinstance(node, ast.Assign) and ast.unparse(node.targets[0]) == name:
                if isinstance(node.value, ast.Constant) and node.value.value is None:
                    continue
                return literal(node.value)
        raise ValueError(f"Missing overview field {name}")

    known["TURQUOISE"] = field(state, "TURQUOISE")
    known["Color"] = {"WHITE": field(tree(root / "carbonui/util/color.py"), "WHITE")}
    crime = tree(root / "eve/client/script/ui/crimewatch/crimewatchConst.py")
    for node in ast.walk(crime):
        if isinstance(node, ast.Assign) and isinstance(node.value, ast.Call) and ast.unparse(node.value.func) == "Color":
            known[ast.unparse(node.targets[0])] = tuple(literal(v) / 255 for v in node.value.args[:3]) + (1.0,)
    for key, name in [("CRIMINAL_RED", "Criminal"), ("SUSPECT_YELLOW", "Suspect"), ("DISAPPROVAL_COLOR", "Disapproval")]:
        known[key] = field(crime, name)

    colors = field(state, "STATE_COLORS")
    for node in ast.walk(state):
        if isinstance(node, ast.Call) and ast.unparse(node.func) == "STATE_COLORS.update":
            colors.update(literal(node.args[0]))
        if isinstance(node, ast.Assign) and isinstance(node.value, ast.Tuple) and all(
                isinstance(child, ast.Call) and ast.unparse(child.func) == "GetByLabel" for child in node.value.elts):
            known[ast.unparse(node.targets[0])] = literal(node.value)
    props = field(state, "self.props")
    blinks = field(state, "self.defaultBlinkStates")

    def order(where):
        prefix = "self.default" + where.title()
        enabled = field(state, prefix + "States")
        for flag in field(state, prefix + "Order"):
            row = props[flag]
            color = row[6] if where == "background" and row[6] else row[2]
            yield dict(flag=flag, on=flag in enabled, color=colors[color][0], blink=blinks.get((where, flag), False))

    rows = [dict(flag=flag, text=row[0], label=row[1], hint=row[3], iconIndex=row[4],
                 iconColor=row[5], flagColor=colors[row[2]][0]) for flag, row in props.items()
            if flag != flags["flagForcedOn"]]
    return dict(states=rows, flag=list(order("flag")), background=list(order("background")),
                filterGroups=sorted(field(state, "self.filterGroups")), special=field(state, "npcGroups"),
                categories=field(tactical, "validCategories"), exclude=field(tactical, "filterGroups"),
                charge=ids["categoryCharge"], bombs=field(tactical, "bombGroups"))


if __name__ == "__main__":
    print(json.dumps(read_defaults(Path(sys.argv[1]))))
