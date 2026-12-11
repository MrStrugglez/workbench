"""The history's order: the branch's own commits and the base's, newest first, in two lanes that meet where the branch starts."""

OWN, BASE = 'own', 'base'


def interleave(own, base):
    """Both newest first, each kept in its own order; a commit of the base that was merged in comes after that merge."""
    own, base, rows = list(own), list(base), []
    waiting = {parent for commit in own for parent in commit['parents'][1:]}
    while own or base:
        if own and (not base or base[0]['id'] in waiting or own[0]['at'] >= base[0]['at']):
            commit = own.pop(0)
            rows.append({**commit, 'lane': OWN})
            waiting = {parent for each in own for parent in each['parents'][1:]}
        else:
            rows.append({**base.pop(0), 'lane': BASE})
    return rows


def marked(rows, not_pushed, ends):
    """Each row with whether GitLab has it and the names that point at it. ends: [(kind, name, commit id)]."""
    return [{**row, 'pushed': row['id'] not in not_pushed, 'names': [{'kind': kind, 'name': name} for kind, name, commit in ends if commit == row['id']]}
            for row in rows]
