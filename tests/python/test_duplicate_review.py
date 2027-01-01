"""Opt-in duplicate review is a project-scoped, read-only roster projection."""
from importlib import import_module

from test_business_workflow import workflow_api

PATH = '/api/data/project-risks'
REVIEW = {'projectId': 'show', 'view': 'duplicates'}


def test_comparison_requires_unique_scope_and_existing_risk_permissions(workflow_api, monkeypatch):
    api = workflow_api
    api.save(projects=[{'id': 'show', 'name': '冬季'}])
    api.json(PATH, query=REVIEW, authenticated=False, status=401)
    api.json(PATH, query={**REVIEW, 'projectId': 'other'}, status=404)
    for query in ({'view': 'duplicates'}, {'projectId': 'show', 'page': 1},
                  {**REVIEW, 'view': 'other'}, {**REVIEW, 'idCard': '123'}):
        api.json(PATH, query=query, status=400)
    for page in ('0', '-2', '1.5', ' 1', '10000000', '００１'):
        api.json(PATH, query={**REVIEW, 'page': page}, status=400)
    for extra in ('view=duplicates', 'projectId=show', 'page=2'):
        api.json(PATH + '?projectId=show&view=duplicates&page=1&' + extra, status=400)
    result = api.response(PATH, query=REVIEW)
    assert result['headers']['Cache-Control'] == 'no-store'
    assert result['body']['groups'] == [] and result['body']['pages'] == result['body']['page'] == 1
    permissions = import_module('server.resources.events')
    for denied in ('players', 'organizations', 'projects'):
        monkeypatch.setattr(permissions, 'has_permission', lambda role, module, action: module != denied)
        api.json(PATH, query=REVIEW, status=403)


def test_overlapping_groups_match_summary_and_disclose_only_comparison_fields(workflow_api):
    api = workflow_api
    card = '00000020000101003X'
    api.save(projects=[{'id': pid, 'name': '项目'} for pid in ('show', 'other')],
             organizations=[{'id': oid, 'name': '合作机构'} for oid in ('one', 'two')])

    def player(key, name, number='', org='one', project='show'):
        return {'id': key, 'projectId': project, 'name': name, 'idCard': number, 'orgId': org,
                'phone': '13800000001', 'note': '私人备注', 'stage': '复赛', 'category': '声乐', 'level': '五级'}

    api.save(players=[
        player('c', '同名Ａ', card.lower()), player('b', '同名a'),
        player('a', '另一人', card), player('d', '同名a', org='two'),
        player('e', '其他项目', card, project='other'), player('f', '另一人', '000000200001010005'),
    ])
    before = api.snapshot()['_revisions']
    summary = api.json(PATH, query={'projectId': 'show'})
    assert 'groups' not in summary
    result = api.json(PATH, query=REVIEW)
    assert result['registered'] == summary['registered'] == 5
    assert result['duplicateCardGroups'] == summary['duplicateCardGroups'] == 1
    assert result['sameNameGroups'] == summary['sameNameGroups'] == 1
    assert [(g['index'], g['kind'], g['count'], g['offset'], [p['playerId'] for p in g['members']])
            for g in result['groups']] == [(1, 'card', 2, 0, ['a', 'c']), (2, 'name', 2, 0, ['b', 'c'])]
    assert result['groups'][1]['members'][0] == {
        'playerId': 'b', 'name': '同名a', 'orgName': '合作机构', 'category': '声乐',
        'level': '五级', 'stage': '复赛', 'hasCard': False,
    }
    assert result['groups'][0]['members'][1]['hasCard'] is True
    assert all(value not in str(result) for value in ('其他项目', 'idCard', '0000002000', '私人备注', '13800000001'))
    assert api.snapshot()['_revisions'] == before


def test_large_group_continues_on_next_page_and_stale_page_clamps(workflow_api):
    api = workflow_api
    api.save(projects=[{'id': 'show', 'name': '冬季'}],
             organizations=[{'id': 'one', 'name': '合作机构'}])
    players = [{'id': f'a{i:03}', 'name': '同名甲' if i < 61 else '同名乙',
                'orgId': 'one', 'projectId': 'show'} for i in range(63)]
    api.save(players=players)
    first = api.json(PATH, query=REVIEW)
    last = api.json(PATH, query={**REVIEW, 'page': '2'})
    assert first['pages'] == last['page'] == 2
    assert len(first['groups']) == 1 and len(first['groups'][0]['members']) == 60
    assert [(g['index'], g['offset'], g['count']) for g in last['groups']] == [(1, 60, 61), (2, 0, 2)]
    assert [p['playerId'] for page in (first, last) for g in page['groups']
            for p in g['members']] == [p['id'] for p in players]
    # A 59-record group leaves one slot. Keep the following pair together.
    api.save(players=players[2:])
    assert [g['count'] for g in api.json(PATH, query=REVIEW)['groups']] == [59]
    assert [g['count'] for g in api.json(PATH, query={**REVIEW, 'page': '2'})['groups']] == [2]
    api.save(players=players[:2])
    updated = api.json(PATH, query={**REVIEW, 'page': '2'})
    assert updated['page'] == updated['pages'] == 1 and updated['groups'][0]['count'] == 2
