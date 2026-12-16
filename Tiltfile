local_resource(
    'marbles3d',
    serve_cmd='bun run dev',
    readiness_probe=probe(
        http_get=http_get_action(port=3000, path='/'),
    ),
)
