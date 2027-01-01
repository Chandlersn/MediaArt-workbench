"""Optimistic editing of live scores, attendance and issued-certificate impact."""
from importlib import import_module

from test_business_workflow import workflow_api
from test_event_awards import request_awards, scored
from test_events import PATH, SCOPE, schedule, update


def current(api):
    return api.json(PATH, query=SCOPE)


def save(api, state, action, *, status=200, **fields):
    ids = fields.get('ids') or [c['id'] for c in fields.get('changes', [])]
    return api.json(PATH, 'POST', {
        'runId': state['run']['id'], 'revision': state['run']['revision'], 'action': action,
        'entryVersions': {key: state['entryVersions'][key] for key in ids}, **SCOPE, **fields
    }, status=status)


def test_disjoint_updates_merge_and_return_fresh_rows(workflow_api):
    api = workflow_api
    state = schedule(api)
    first, second, third = [r['id'] for r in state['entries']]
    save(api, state, 'attendance', attendance='present', ids=[first])
    panel = current(api)
    attendance = save(api, state, 'attendance', attendance='present', ids=[second])
    assert [r['attendance'] for r in attendance['detail']['entries']] == ['present', 'present', 'pending']
    # Old clients without per-row data still require an exact whole-run match.
    update(api, panel, 'scores', status=409, changes=[{'id': first, 'score': 100}])
    changes = [{'id': first, 'score': 0}]
    before = current(api)
    preview = save(api, panel, 'scorePreview', changes=changes)
    assert preview['impacts'] == [] and current(api) == before
    saved = save(api, panel, 'scores', changes=changes, impactVersion=preview['impactVersion'])
    fresh = current(api)
    assert fresh['entries'][0]['score'] == 0 and fresh['entries'][1]['attendance'] == 'present'
    assert saved['revision'] == saved['detail']['run']['revision'] == fresh['run']['revision']
    assert saved['entryVersions'][first] == fresh['entryVersions'][first] != panel['entryVersions'][first]
    assert all(value == fresh[key] for key, value in saved['detail'].items())
    save(api, state, 'attendance', status=409, attendance='absent', ids=[third, second])
    assert current(api) == fresh


def test_conflicts_invalidate_entire_group_and_never_skip_live_registration(workflow_api):
    api = workflow_api
    _, (first, second, third) = scored(api)
    panel = current(api)
    changes = [{'id': first, 'score': 8800}, {'id': second, 'score': 9200}]
    save(api, panel, 'scores', changes=changes, entryVersions={}, status=400)
    save(api, panel, 'scores', changes=changes, entryVersions=panel['entryVersions'], status=400)
    save(api, panel, 'scores', changes=changes, projectId='elsewhere', status=409)
    save(api, panel, 'scores', changes=[changes[1]])
    live = current(api)
    assert live['entries'][1]['score'] == 9200
    save(api, panel, 'scorePreview', changes=changes, status=409)
    save(api, panel, 'scores', changes=changes, status=409)
    assert current(api) == live
    # Even with a current run revision an outdated row token must not pass.
    save(api, panel, 'scores', revision=live['run']['revision'], changes=changes, status=409)
    save(api, panel, 'scores', changes=[changes[0]])
    players = api.snapshot()['players']
    next(p for p in players if p['id'] == 'c')['category'] = '舞蹈'
    api.save(players=players)
    save(api, panel, 'scores', changes=[{'id': third, 'score': 9600}], status=409)
    assert [r['score'] for r in current(api)['entries']] == [8800, 9200, 0]


def test_issued_peers_and_subsequent_changes_require_new_confirmation(workflow_api):
    api = workflow_api
    state, (first, second, third) = scored(api)
    panel = current(api)
    changes = [{'id': third, 'score': 9900}]
    early = save(api, panel, 'scorePreview', changes=changes)
    assert not early['impacts']
    request_awards(api, state, issue=request_awards(api, state))
    original = api.snapshot()['certificates']
    save(api, panel, 'scores', changes=changes, status=409)
    save(api, panel, 'scores', changes=changes, impactVersion=early['impactVersion'], status=409)
    preview = save(api, panel, 'scorePreview', changes=changes)
    assert [(r['id'], r['rank'], r['nextRank']) for r in preview['impacts']] == [(first, 1, 2), (second, 1, 2)]
    assert current(api) == panel
    save(api, panel, 'scores', changes=changes, impactVersion=preview['impactVersion'])
    panel = current(api)
    clear = [{'id': second, 'score': None}]
    warning = save(api, panel, 'scorePreview', changes=clear)
    assert warning['impacts'][0]['nextRank'] is None
    save(api, panel, 'scores', changes=clear, impactVersion=preview['impactVersion'], status=409)
    save(api, panel, 'scores', changes=clear, impactVersion=warning['impactVersion'])
    assert api.snapshot()['certificates'] == original
    store = import_module('server.database.store').data_store
    with store.db.transaction() as conn:
        audit = conn.execute("SELECT * FROM audit_logs WHERE action='correct_event_score' AND resource_id=?",
                             (second,)).fetchone()
        assert audit['created_at'] and audit['username'] == 'workflow-admin'
        assert '98.00 → 清空' in audit['details']
