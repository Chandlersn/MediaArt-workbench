"""An issued result is frozen. Only the original entry can trigger a new review."""
from importlib import import_module

from test_business_workflow import workflow_api
from test_event_awards import request_awards, scored
from test_events import update
from test_print_handoff import PATH, batch


def issue(api):
    state, ids = scored(api)
    preview = request_awards(api, state)
    session = request_awards(api, state, issue=preview)['sessionId']
    first, second = [r['certNumber'] for r in preview['rows'] if r['state'] == 'ready']
    return state, ids, session, first, second


def test_handoff_review_includes_rank_changes_and_only_active_selected_certificates(workflow_api):
    api = workflow_api
    state, ids, session, first, second = issue(api)

    def handoff(*numbers):
        return api.json(PATH, 'POST', batch(*numbers, session=session))

    baseline = handoff(second, first)
    assert 'reviewResults' not in baseline
    # The original third place was not issued a certificate. Its new score changes
    # the ranks of two previously tied winners, even though their scores did not change.
    update(api, state, 'scores', changes=[{'id': ids[2], 'score': 9900}])
    affected = handoff(second, first)
    assert affected['rows'] == baseline['rows']
    reviews = affected['reviewResults']
    assert [r['certNumber'] for r in reviews] == [second, first]
    assert all(set(r) == {'certNumber', 'version'} for r in reviews)
    assert reviews[0]['version'] != reviews[1]['version']
    assert handoff(first)['reviewResults'] == [reviews[1]]
    # Another score edit that keeps the same ranks does not invalidate either confirmation.
    update(api, state, 'scores', changes=[{'id': ids[2], 'score': 9950}])
    assert handoff(second, first)['reviewResults'] == reviews
    update(api, state, 'scores', changes=[{'id': ids[2], 'score': 0}])
    assert handoff(second, first) == baseline
    update(api, state, 'scores', changes=[{'id': ids[0], 'score': 9600}])
    changed = handoff(second, first)
    assert changed['rows'] == baseline['rows']
    assert [r['certNumber'] for r in changed['reviewResults']] == [first]
    version = changed['reviewResults'][0]['version']
    update(api, state, 'scores', changes=[{'id': ids[0], 'score': None}])
    assert handoff(first)['reviewResults'][0]['version'] != version
    certs = api.snapshot()['certificates']
    certs.append({'sessionId': 'other', 'certNumber': first, 'playerName': '同名', 'award': '一等奖'})
    next(c for c in certs if c['certNumber'] == first)['isWithdrawn'] = 1
    api.save(certificates=certs)
    assert 'reviewResults' not in api.json(PATH, 'POST', batch(first, session='other'))
    assert 'reviewResults' not in handoff(first, second)
    assert handoff(first, second)['withdrawn'] == [first]


def test_edited_ledger_and_missing_receipt_do_not_silently_reuse_a_review(workflow_api):
    api = workflow_api
    _, _, session, first, second = issue(api)
    data = api.snapshot()
    cert = next(c for c in data['certificates'] if c['certNumber'] == first)
    cert['award'] = '人工调整'
    api.save(certificates=data['certificates'])
    request = batch(first, second, session=session)
    result = api.json(PATH, 'POST', request)
    assert [r['certNumber'] for r in result['reviewResults']] == [first]
    del data['certSettings']['sessionMeta'][session]['eventResults']
    api.save(certSettings=data['certSettings'])
    changed = api.json(PATH, 'POST', request)
    assert [r['certNumber'] for r in changed['reviewResults']] == [first, second]
    assert result['reviewResults'][0]['version'] != changed['reviewResults'][0]['version']


def test_event_registration_mismatch_matches_award_review_and_resolves_with_the_source(workflow_api):
    api = workflow_api
    state, _, session, first, second = issue(api)
    request = batch(first, second, session=session)
    players = api.snapshot()['players']
    api.save(players=[{**p, 'name': '更名'} if p['id'] == 'b' else p for p in players])
    assert request_awards(api, state)['rows'][0]['review']
    changed = api.json(PATH, 'POST', request)
    assert [r['certNumber'] for r in changed['reviewResults']] == [first]
    assert '更名' not in str(changed)
    api.save(players=players)
    assert 'reviewResults' not in api.json(PATH, 'POST', request)


def test_impact_preview_ties_nulls_group_boundaries_and_original_award(workflow_api):
    api = workflow_api
    state, ids, session, first, second = issue(api)
    module = import_module('server.resources.issued_review')
    with import_module('server.database.store').data_store.db.transaction() as conn:
        run = conn.execute('SELECT * FROM event_runs WHERE id=?', (state['run']['id'],)).fetchone()
        changes = [{'id': ids[2], 'score': 9900}]
        items = module.score_impacts(conn, run, changes)
        assert [r['certNumber'] for r in items] == [first, second]
        assert all((r['score'], r['nextScore'], r['rank'], r['nextRank']) == (9800, 9800, 1, 2)
                   and r['award'] == '一等奖' and r['sessionId'] == session for r in items)
        assert module.issued_reviews(conn, session) == {}
        conn.execute("UPDATE event_entries SET level='其他' WHERE id=?", (ids[2],))
        assert not module.score_impacts(conn, run, changes)
        changed, = module.score_impacts(conn, run, [{'id': ids[0], 'score': None}])
        assert changed['number'] == '001' and changed['nextRank'] is None and changed['nextScore'] is None
        conn.execute('UPDATE event_entries SET score=9900 WHERE id=?', (ids[2],))
        assert module.issued_reviews(conn, session, [first]) == module.issued_reviews(conn, session) == {}
