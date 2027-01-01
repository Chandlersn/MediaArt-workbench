"""The event-day recovery workflow must not move a mismatch to a second event."""
from importlib import import_module
import json

import bcrypt
import pytest

from test_business_workflow import workflow_api
from test_events import PATH, SCOPE, schedule, update

OTHER = dict(projectId='other', stage='预选赛')


def preview(api, state, status=200):
    return api.json(PATH, status=status, query={
        'view': 'registration', 'entryId': state['entries'][0]['id'],
        'runId': state['run']['id'], 'revision': state['run']['revision']})


def apply(api, state, proposal, method, status=200):
    return update(api, state, 'resolveRegistration', status=status, entryId=proposal['entryId'],
                  reviewVersion=proposal['reviewVersion'], method=method,
                  retractEntryId=proposal.get('retractEntryId') if method == 'retract' else None)


def move(api, state, **patch):
    players = api.snapshot()['players']
    first = next(p for p in players if p['id'] == state['entries'][0]['playerId'])
    first.update(patch)
    api.save(players=players)


def linked(api):
    state = schedule(api)
    first = state['entries'][0]['id']
    update(api, state, 'attendance', ids=[first], attendance='present')
    update(api, state, 'scores', changes=[{'id': first, 'score': 0}])
    api.save(projects=[*api.snapshot()['projects'], dict(id='other', name='春季活动')])
    move(api, state, **OTHER, category='美术', customFields={
        'registrationScope': SCOPE, 'workName': '合唱', 'instructor': '老师', 'secret': 'hidden'})
    api.save(players=[*api.snapshot()['players'], dict(id='d', name='同名', **OTHER)])
    other = api.json(PATH, query=OTHER)
    api.json(PATH, 'POST', {**OTHER, 'action': 'plan', 'order': ['d', 'b'], 'venue': '大厅',
             'slotMinutes': 3, 'groupMode': 'all', 'breakEvery': 0, 'breakMinutes': 0,
             'startsAt': '2026-12-30T12:00', 'rosterRevision': other['rosterRevision']})
    return api.json(PATH, query=SCOPE), api.json(PATH, query=OTHER)


def test_distinct_registration_keeps_both_slots_and_uses_only_scoped_work(workflow_api):
    api = workflow_api
    state, other = linked(api)
    old = state['entries'][0]
    assert old['changed']
    review = preview(api, state)
    assert review['changes'] == ['projectId', 'stage', 'category']
    assert review['others'][0]['position'] == 2 and review['scopedFields']
    assert set(review['methods']) == {'separate', 'retract'}
    assert 'hidden' not in json.dumps(review) and '13800000001' not in json.dumps(review)
    apply(api, state, review, 'restore', 409)
    apply(api, state, review, 'adopt', 409)
    reply = apply(api, state, review, 'separate')
    assert reply['playerId'] != 'b'
    assert api.json(PATH, query=OTHER) == other
    same = api.json(PATH, query=SCOPE)
    assert same['entries'][0] == {**old, 'changed': False, 'playerId': reply['playerId']}
    assert same['entries'][1:] == state['entries'][1:]
    new = next(p for p in api.snapshot()['players'] if p['id'] == reply['playerId'])
    assert not new['phone'] and not new['idCard'] and not new['stageHistory']
    assert new['customFields'] == dict(registrationScope=SCOPE, workName='合唱', instructor='老师')
    report = api.json('/api/data/event-awards', 'POST', dict(action='preview', runId=same['run']['id'],
                      revision=same['run']['revision']))
    assert report['rows'][0]['state'] == 'ready' and report['rows'][0]['workName'] == '合唱'
    apply(api, state, review, 'separate', 409)
    assert len(api.snapshot()['players']) == 5
    update(api, same, 'scores', changes=[{'id': old['id'], 'score': 9275}])
    update(api, same, 'advance', ids=[old['id']], nextStage='决赛')
    assert api.json(PATH, query=OTHER) == other


def test_retract_only_an_untouched_other_tail(workflow_api):
    api = workflow_api
    state, other = linked(api)
    review = preview(api, state)
    apply(api, state, {**review, 'retractEntryId': other['entries'][0]['id']}, 'retract', 409)
    assert api.json(PATH, query=OTHER) == other
    apply(api, state, review, 'retract')
    current = api.json(PATH, query=SCOPE)
    assert current['entries'][0] == {**state['entries'][0], 'changed': False}
    restored = next(p for p in api.snapshot()['players'] if p['id'] == 'b')
    assert restored['customFields']['secret'] == 'hidden' and restored['category'] == '声乐'
    remaining = api.json(PATH, query=OTHER)
    assert remaining['run']['revision'] != other['run']['revision']
    assert remaining['entries'] == other['entries'][:1]
    assert len(remaining['roster']) == 1
    store = import_module('server.database.store').data_store
    assert store.db.fetchval("SELECT COUNT(*) FROM audit_logs WHERE action='resolve_event_registration'") == 1


def test_second_run_checkin_and_edits_invalidate_review(workflow_api):
    api = workflow_api
    state, other = linked(api)
    proposal = preview(api, state)
    update(api, other, 'attendance', ids=[other['entries'][0]['id']], attendance='present')
    apply(api, state, proposal, 'retract', 409)
    proposal = preview(api, state)
    assert proposal['methods'] == ['separate']
    apply(api, state, proposal, 'retract', 409)
    move(api, state, name='已更名')
    apply(api, state, proposal, 'separate', 409)
    assert len(api.snapshot()['players']) == 4
    assert len(api.json(PATH, query=OTHER)['entries']) == 2


def test_same_round_edits_restore_or_adopt_only_checked_identity(workflow_api):
    api = workflow_api
    state = schedule(api)
    first = state['entries'][0]
    move(api, state, name='新姓名', category='京剧', level='三级', orgId=None, note='其他修改')
    review = preview(api, state)
    assert review['changes'] == ['name', 'orgId', 'category', 'level']
    assert review['methods'] == ['restore', 'adopt'] and review['changesRank']
    apply(api, state, review, 'restore')
    assert api.json(PATH, query=SCOPE)['entries'] == state['entries']
    assert next(p for p in api.snapshot()['players'] if p['id'] == 'b')['note'] == '其他修改'
    move(api, state, name='确认姓名', category='舞蹈')
    review = preview(api, state)
    apply(api, state, review, 'adopt')
    same = api.json(PATH, query=SCOPE)
    assert same['entries'][0] == {**first, 'name': '确认姓名', 'category': '舞蹈'}
    update(api, same, 'attendance', ids=[first['id']], attendance='present')
    preview(api, same, 409)


def test_missing_entrant_and_issued_certificate_are_not_reassigned(workflow_api):
    api = workflow_api
    state = schedule(api)
    first = state['entries'][0]
    api.save(players=[p for p in api.snapshot()['players'] if p['id'] != first['playerId']],
             certificates=[{'sessionId': 's', 'certNumber': 'C01', 'projectId': 'show',
                            'playerId': 'b', 'importId': 'event:' + first['id'], 'playerName': '原值'}])
    certs = api.snapshot()['certificates']
    review = preview(api, state)
    assert review['methods'] == ['recreate'] and review['current'] is None
    apply(api, state, review, 'recreate')
    assert api.json(PATH, query=SCOPE)['entries'] == state['entries']
    move(api, state, category='变更')
    review = preview(api, state)
    assert review['methods'] == ['restore'] and review['hasCertificate']
    apply(api, state, review, 'adopt', 409)
    apply(api, state, review, 'restore')
    assert api.snapshot()['certificates'] == certs


def test_reader_can_review_only_and_editor_cannot_remove_another_slot(workflow_api):
    api = workflow_api
    state, other = linked(api)
    proposal = preview(api, state)
    store = import_module('server.database.store').data_store
    for role in ('viewer', 'editor'):
        store.users.create({'id': role, 'username': role, 'role': role,
                            'password': bcrypt.hashpw(b'pass-recovery', bcrypt.gensalt(rounds=4)).decode()})
        login = api.json('/api/auth/login', 'POST', {'username': role, 'password': 'pass-recovery'}, authenticated=False)
        api.token = login['access_token']
        review = preview(api, state)
        assert 'retract' not in review['methods']
        if role == 'viewer':
            assert not review['canEdit']
            apply(api, state, review, 'separate', 403)
        apply(api, state, proposal, 'retract', 403 if role == 'viewer' else 409)
        assert api.json(PATH, query=OTHER)['entries'] == other['entries']


def test_other_run_and_player_rolled_back_if_update_fails(workflow_api, monkeypatch):
    api = workflow_api
    state, other = linked(api)
    proposal = preview(api, state)
    store = import_module('server.database.store').data_store
    module = import_module('server.resources.event_recovery')
    def interrupt(*args):
        raise RuntimeError('test rollback')
    monkeypatch.setattr(module, '_participant', interrupt)
    with pytest.raises(RuntimeError, match='test rollback'), store.db.transaction(immediate=True) as conn:
        run = conn.execute('SELECT * FROM event_runs WHERE id=?', (state['run']['id'],)).fetchone()
        module.resolve(conn, run, dict(**proposal, method='retract'), {'user': {'role': 'admin'}})
    assert api.json(PATH, query=OTHER) == other
    assert api.json(PATH, query=SCOPE) == state


def test_awarded_rank_and_stage_history_are_protected(workflow_api):
    api = workflow_api
    state = schedule(api)
    team = state['entries']
    update(api, state, 'attendance', ids=[team[1]['id']], attendance='present')
    update(api, state, 'scores', changes=[{'id': team[1]['id'], 'score': 9200}])
    update(api, state, 'advance', ids=[team[1]['id']], nextStage='决赛')
    move(api, state, category='其他')
    proposal = preview(api, state)
    assert proposal['rankLocked'] and 'adopt' not in proposal['methods']
    apply(api, state, proposal, 'adopt', 409)
    apply(api, state, proposal, 'restore')
    assert api.json(PATH, query=SCOPE)['entries'][1]['advancedTo'] == '决赛'
