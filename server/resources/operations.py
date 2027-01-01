"""Authenticated business endpoints. Imports are lazy and fixed by this table."""
from dataclasses import dataclass
from importlib import import_module


@dataclass(frozen=True)
class Operation:
    module: str
    handler: str
    project_view: bool = False
    undo: bool = False


# Registration is explicit. Never derive an import path from a request.
OPERATIONS = {
    ('POST', '/api/data/external-tools'): Operation('server.resources.external_tools', 'external_tools', project_view=True),
    ('GET', '/api/data/project-tasks'): Operation('server.resources.project_tasks', 'project_tasks', project_view=True),
    ('GET', '/api/data/project-risks'): Operation('server.resources.project_risks', 'project_risks', project_view=True),
    ('GET', '/api/data/material-check'): Operation('server.resources.project_tasks', 'material_check', project_view=True),
    ('GET', '/api/data/project-report'): Operation('server.resources.project_report', 'project_report', project_view=True),
    ('GET', '/api/data/cost-sources'): Operation('server.resources.cost_sources', 'cost_sources', project_view=True),
    ('POST', '/api/data/event-awards'): Operation('server.resources.event_awards', 'event_awards'),
    ('POST', '/api/data/archive-record'): Operation('server.resources.library_archive', 'archive_record'),
    ('POST', '/api/data/intake-file'): Operation('server.materials.intake', 'intake'),
    ('POST', '/api/data/intake-undo'): Operation('server.materials.intake', 'intake', undo=True),
}
for feature in ('events', 'delivery', 'workday'):
    for method in ('GET', 'POST'):
        OPERATIONS[method, '/api/data/' + feature] = Operation('server.resources.' + feature, feature)


def dispatch_operation(operation, ctx, authenticate, authorize):
    """Run the common gates before loading the feature and its own permission checks."""
    result = authenticate(ctx)
    if result is None and operation.project_view:
        result = authorize(ctx, 'projects', 'view')
    if result is None:
        handler = getattr(import_module(operation.module), operation.handler)
        result = handler(ctx, undo=True) if operation.undo else handler(ctx)
    result['headers']['Cache-Control'] = 'no-store'
    return result
