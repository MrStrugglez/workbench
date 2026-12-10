"""MR health: what stops a ticket's MR merging, from one GitLab GraphQL request each time the ticket's page asks:
every merge check GitLab's own merge widget runs, the reviewers and what each said, who approved, the threads still
open, the pipeline, and when it's merged, who merged it."""

import json
import re

import wb_gitlab
from wb_mr_conflicts import judged

QUERY = '''query { project(fullPath: %s) { mergeRequest(iid: %s) {
  iid title state draft sourceBranch targetBranch webUrl detailedMergeStatus conflicts divergedFromTargetBranch
  autoMergeEnabled mergedAt mergeUser { name } approved approvedBy { nodes { name } }
  reviewers { nodes { name mergeRequestInteraction { reviewState approved } } }
  resolvableDiscussionsCount resolvedDiscussionsCount headPipeline { status } commitCount
  mergeabilityChecks { identifier status } } } }'''
# A merge request's address: https://<host>/<project path>/-/merge_requests/<iid>
MR_PATH = re.compile(r'^https?://[^/]+/(.+?)/-/merge_requests/\d+')


def the_mr(ticket):
    """The MR the ticket's page is about: its open one, else its latest."""
    mrs = ticket['mergeRequests']
    return next((m for m in mrs if m['state'] == 'opened'), mrs[0] if mrs else None)


def health(project_id, iid):
    ticket = wb_gitlab.cached_ticket(project_id, iid)
    if not ticket:
        raise LookupError('That ticket is not open and assigned to you.')
    mr = the_mr(ticket)
    if not mr:
        return {'mr': None}
    found = MR_PATH.match(mr.get('webUrl') or '')
    if not found:
        raise LookupError(f"Can't tell which project !{mr['iid']} is in.")
    node = (wb_gitlab.graphql(QUERY % (json.dumps(found.group(1)), json.dumps(str(mr['iid'])))).get('project') or {}).get('mergeRequest')
    if not node:
        raise LookupError(f"GitLab didn't find !{mr['iid']}.")
    return shape(node)


def lower(value):
    return value.lower() if isinstance(value, str) else value


def shape(node):
    """GitLab's answer as the band draws it. Checks GitLab doesn't run on this project (INACTIVE) are left out."""
    names = lambda field: [person.get('name') for person in ((node.get(field) or {}).get('nodes') or [])]
    resolvable = node.get('resolvableDiscussionsCount') or 0
    commits, conflicts, status = node.get('commitCount'), bool(node.get('conflicts')), lower(node.get('detailedMergeStatus'))
    checks = [{'id': lower(check['identifier']), 'status': lower(check['status'])} for check in node.get('mergeabilityChecks') or [] if check.get('status') != 'INACTIVE']
    if node.get('state') == 'opened':
        failed = any(check['id'] == 'conflict' and check['status'] == 'failed' for check in checks)
        conflicts, status = judged(('health', node.get('webUrl')), conflicts or failed, status, commits, commits)
        if failed and not conflicts:
            checks = [check for check in checks if check['id'] != 'conflict']
    return {
        'mr': {'iid': int(node['iid']), 'title': node.get('title') or '', 'state': node.get('state'),
               'draft': bool(node.get('draft')), 'sourceBranch': node.get('sourceBranch'),
               'targetBranch': node.get('targetBranch'), 'webUrl': node.get('webUrl')},
        'status': status,
        'checks': checks,
        'conflicts': conflicts,
        'behind': bool(node.get('divergedFromTargetBranch')),
        'approved': bool(node.get('approved')),
        'approvedBy': names('approvedBy'),
        'reviewers': [{'name': person.get('name'),
                       'state': lower((person.get('mergeRequestInteraction') or {}).get('reviewState')),
                       'approved': bool((person.get('mergeRequestInteraction') or {}).get('approved'))}
                      for person in ((node.get('reviewers') or {}).get('nodes') or [])],
        'threads': {'open': resolvable - (node.get('resolvedDiscussionsCount') or 0), 'all': resolvable},
        'pipeline': lower((node.get('headPipeline') or {}).get('status')),
        'autoMerge': bool(node.get('autoMergeEnabled')),
        'mergedAt': node.get('mergedAt'),
        'mergedBy': (node.get('mergeUser') or {}).get('name'),
    }


def routes(app):
    def mr_health(query):
        project_id, iid = query.get('projectId', ''), query.get('iid', '')
        if not (project_id.isdigit() and iid.isdigit()):
            raise ValueError('Bad ticket.')
        return health(int(project_id), int(iid))

    return {'GET /api/mr-health': mr_health}
