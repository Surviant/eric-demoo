# API source

The API implementation will live here. It owns HTTP routing, SQLite persistence, jobs, events and Railway startup.

The API may depend on packages, but packages must not import from `apps/api`.

