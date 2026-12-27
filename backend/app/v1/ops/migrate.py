"""Apply, disable, and roll back operations extension tables.

``create_all`` adds missing tables on a process that already imports the
models. It does not record a version and it is not the upgrade path for a
database created from ``001_init.sql`` alone. ``ensure_ops_storage`` applies
``db/migrations/002_ops_foundations.sql`` when the extension tables are absent,
installs scope triggers, and records version ``002``. Running it again is a
no-op aside from ``CREATE ... IF NOT EXISTS`` guards.

Rollback drops only the extension tables. Seeded assets, samples, rules,
queues, identities, evidence, and tickets stay.
"""

from __future__ import annotations

import re
from pathlib import Path

from sqlalchemy import inspect, text
from sqlalchemy.orm import Session

from app.v1.ops.models import (
    DISCOVERY_VERSION,
    FOUNDATIONS_VERSION,
    INGEST_VERSION,
    SIMULATOR_VERSION,
    ANALYSIS_VERSION,
    ACTIVATION_VERSION,
    EDITOR_VERSION,
    LOOP_VERSION,
    ADVISORY_VERSION,
    FEEDBACK_VERSION,
    GATEWAY_VERSION,
    BRIDGE_VERSION,
    TOPOLOGY_VERSION,
)
from app.v1.store import utcnow

# parents: ops, v1, app, backend, repository root.
MIGRATIONS = Path(__file__).resolve().parents[4] / "db" / "migrations"

_SQLITE_GUARDS = (
    """
    CREATE TRIGGER IF NOT EXISTS trg_asset_profiles_line
    BEFORE INSERT ON asset_profiles
    FOR EACH ROW
    WHEN (
        SELECT line_id FROM assets
        WHERE site_id = NEW.site_id AND id = NEW.asset_id
    ) IS NOT NEW.line_id
    BEGIN
        SELECT RAISE(ABORT, 'asset line mismatch');
    END
    """,
    """
    CREATE TRIGGER IF NOT EXISTS trg_topology_edges_line
    BEFORE INSERT ON topology_edges
    FOR EACH ROW
    WHEN (
        SELECT line_id FROM assets
        WHERE site_id = NEW.site_id AND id = NEW.from_asset_id
    ) IS NOT NEW.line_id
    OR (
        SELECT line_id FROM assets
        WHERE site_id = NEW.site_id AND id = NEW.to_asset_id
    ) IS NOT NEW.line_id
    BEGIN
        SELECT RAISE(ABORT, 'topology line mismatch');
    END
    """,
    """
    CREATE TRIGGER IF NOT EXISTS trg_signal_bindings_scope
    BEFORE INSERT ON signal_bindings
    FOR EACH ROW
    WHEN (
        SELECT asset_id FROM signals
        WHERE site_id = NEW.site_id AND id = NEW.signal_id
    ) IS NOT NEW.asset_id
    OR (
        SELECT line_id FROM assets
        WHERE site_id = NEW.site_id AND id = NEW.asset_id
    ) IS NOT (
        SELECT line_id FROM connections
        WHERE site_id = NEW.site_id AND id = NEW.connection_id
    )
    BEGIN
        SELECT RAISE(ABORT, 'binding scope mismatch');
    END
    """,
)

_POSTGRES_GUARDS = (
    """
    CREATE OR REPLACE FUNCTION v1.ops_asset_profile_line()
    RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
        IF (
            SELECT line_id FROM v1.assets
            WHERE site_id = NEW.site_id AND id = NEW.asset_id
        ) IS DISTINCT FROM NEW.line_id THEN
            RAISE EXCEPTION 'asset line mismatch' USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
    END;
    $$
    """,
    """
    DROP TRIGGER IF EXISTS trg_asset_profiles_line ON v1.asset_profiles
    """,
    """
    CREATE TRIGGER trg_asset_profiles_line
    BEFORE INSERT OR UPDATE ON v1.asset_profiles
    FOR EACH ROW EXECUTE FUNCTION v1.ops_asset_profile_line()
    """,
    """
    CREATE OR REPLACE FUNCTION v1.ops_topology_line()
    RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
        IF (
            SELECT line_id FROM v1.assets
            WHERE site_id = NEW.site_id AND id = NEW.from_asset_id
        ) IS DISTINCT FROM NEW.line_id
        OR (
            SELECT line_id FROM v1.assets
            WHERE site_id = NEW.site_id AND id = NEW.to_asset_id
        ) IS DISTINCT FROM NEW.line_id THEN
            RAISE EXCEPTION 'topology line mismatch' USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
    END;
    $$
    """,
    """
    DROP TRIGGER IF EXISTS trg_topology_edges_line ON v1.topology_edges
    """,
    """
    CREATE TRIGGER trg_topology_edges_line
    BEFORE INSERT OR UPDATE ON v1.topology_edges
    FOR EACH ROW EXECUTE FUNCTION v1.ops_topology_line()
    """,
    """
    CREATE OR REPLACE FUNCTION v1.ops_binding_scope()
    RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
        IF (
            SELECT asset_id FROM v1.signals
            WHERE site_id = NEW.site_id AND id = NEW.signal_id
        ) IS DISTINCT FROM NEW.asset_id
        OR (
            SELECT line_id FROM v1.assets
            WHERE site_id = NEW.site_id AND id = NEW.asset_id
        ) IS DISTINCT FROM (
            SELECT line_id FROM v1.connections
            WHERE site_id = NEW.site_id AND id = NEW.connection_id
        ) THEN
            RAISE EXCEPTION 'binding scope mismatch' USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
    END;
    $$
    """,
    """
    DROP TRIGGER IF EXISTS trg_signal_bindings_scope ON v1.signal_bindings
    """,
    """
    CREATE TRIGGER trg_signal_bindings_scope
    BEFORE INSERT OR UPDATE ON v1.signal_bindings
    FOR EACH ROW EXECUTE FUNCTION v1.ops_binding_scope()
    """,
)


def _column_names(engine, table: str) -> set[str]:
    inspector = inspect(engine)
    if engine.dialect.name == "postgresql":
        columns = inspector.get_columns(table, schema="v1")
    else:
        columns = inspector.get_columns(table)
    return {column["name"] for column in columns}


def _table_names(engine) -> set[str]:
    inspector = inspect(engine)
    if engine.dialect.name == "postgresql":
        return set(inspector.get_table_names(schema="v1"))
    return set(inspector.get_table_names())


def _split_sql(raw: str) -> list[str]:
    statements: list[str] = []
    buffer: list[str] = []
    for line in raw.splitlines():
        stripped = line.strip()
        if stripped.startswith("--"):
            continue
        buffer.append(line)
        if stripped.endswith(";"):
            statement = "\n".join(buffer).strip()
            buffer = []
            if statement:
                statements.append(statement)
    tail = "\n".join(buffer).strip()
    if tail:
        statements.append(tail)
    return statements


def _sqlite_statement(statement: str) -> str | None:
    lead = statement.lstrip().upper()
    if lead.startswith("CREATE SCHEMA") or lead.startswith("COMMENT "):
        return None
    if "DROP CONSTRAINT" in lead or "ADD CONSTRAINT" in lead:
        return None
    translated = statement.replace("v1.", "")
    translated = translated.replace("timestamptz", "text")
    translated = translated.replace("jsonb", "text")
    translated = translated.replace(" uuid", " text")
    translated = translated.replace("(uuid", "(text")
    return translated


_SQLITE_ADD_COLUMN = re.compile(
    r"^ALTER\s+TABLE\s+(\w+)\s+ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS\s+(\w+)\s+(.+);?$",
    re.IGNORECASE | re.DOTALL,
)


def _execute_script(engine, filename: str) -> None:
    raw = (MIGRATIONS / filename).read_text(encoding="utf-8")
    statements = _split_sql(raw)
    with engine.begin() as conn:
        for statement in statements:
            if engine.dialect.name == "sqlite":
                statement = _sqlite_statement(statement)
                if statement is None:
                    continue
                added = _SQLITE_ADD_COLUMN.match(statement.strip())
                if added:
                    table, column, typedef = added.group(1), added.group(2), added.group(3).strip().rstrip(";")
                    present = {row[1] for row in conn.exec_driver_sql(f"PRAGMA table_info({table})").fetchall()}
                    if column in present:
                        continue
                    conn.exec_driver_sql(f"ALTER TABLE {table} ADD COLUMN {column} {typedef}")
                    continue
            elif engine.dialect.name != "postgresql":
                continue
            conn.exec_driver_sql(statement)


def install_ops_guards(engine) -> None:
    if engine.dialect.name == "sqlite":
        statements = _SQLITE_GUARDS
    elif engine.dialect.name == "postgresql":
        statements = _POSTGRES_GUARDS
    else:
        return
    names = _table_names(engine)
    if "asset_profiles" not in names:
        return
    with engine.begin() as conn:
        for statement in statements:
            conn.exec_driver_sql(statement)


def _qualified(engine, name: str) -> str:
    if engine.dialect.name == "postgresql":
        return f"v1.{name}"
    return name


def _record(engine, version: str) -> str:
    table = _qualified(engine, "schema_migrations")
    with engine.begin() as conn:
        existing = conn.execute(
            text(f"SELECT version FROM {table} WHERE version = :version"),
            {"version": version},
        ).first()
        if existing:
            return "already"
        conn.execute(
            text(f"INSERT INTO {table} (version, applied_at) VALUES (:version, :applied_at)"),
            {"version": version, "applied_at": utcnow()},
        )
    return "applied"


def ensure_ops_storage(engine) -> str:
    """Create extension tables when missing, then record versions 002 through 007."""
    names = _table_names(engine)
    if "connections" not in names:
        if "sites" not in names:
            raise RuntimeError("Refusing to apply 002 before the v1 schema exists.")
        _execute_script(engine, "002_ops_foundations.sql")
    install_ops_guards(engine)
    if "sample_extensions" not in _table_names(engine):
        _execute_script(engine, "003_ops_ingest.sql")
    if "sim_emitters" not in _table_names(engine):
        _execute_script(engine, "004_ops_simulator.sql")
    if "ops_approvals" not in _table_names(engine):
        _execute_script(engine, "005_ops_discovery.sql")
    elif "revision" not in _column_names(engine, "candidates"):
        _execute_script(engine, "005_ops_discovery.sql")
    if "schema_migrations" not in _table_names(engine):
        raise RuntimeError("schema_migrations is missing after operations setup.")
    if "topology_heads" not in _table_names(engine):
        _execute_script(engine, "006_ops_topology.sql")
    if "analysis_runs" not in _table_names(engine):
        _execute_script(engine, "007_ops_analysis.sql")
    if "pipelines" in _table_names(engine) and "head_revision" not in _column_names(engine, "pipelines"):
        _execute_script(engine, "008_ops_editor.sql")
    if "ops_replays" not in _table_names(engine):
        _execute_script(engine, "009_ops_activation.sql")
    elif "pipelines" in _table_names(engine) and "activation_cas" not in _column_names(engine, "pipelines"):
        _execute_script(engine, "009_ops_activation.sql")
    if "ops_eval_claims" not in _table_names(engine):
        _execute_script(engine, "010_ops_loop.sql")
    if "ops_predictions" not in _table_names(engine):
        _execute_script(engine, "011_ops_advisory.sql")
    elif "sample_extensions" in _table_names(engine) and "origin" not in _column_names(engine, "sample_extensions"):
        _execute_script(engine, "011_ops_advisory.sql")
    if "ops_advisory_feedback" not in _table_names(engine):
        _execute_script(engine, "012_ops_feedback.sql")
    if "ops_gateway_identities" not in _table_names(engine):
        _execute_script(engine, "013_ops_gateway.sql")
    if "ops_studio_imports" not in _table_names(engine):
        _execute_script(engine, "014_ops_studio.sql")
    _record(engine, FOUNDATIONS_VERSION)
    _record(engine, INGEST_VERSION)
    _record(engine, SIMULATOR_VERSION)
    _record(engine, DISCOVERY_VERSION)
    _record(engine, TOPOLOGY_VERSION)
    _record(engine, ANALYSIS_VERSION)
    _record(engine, EDITOR_VERSION)
    _record(engine, ACTIVATION_VERSION)
    _record(engine, LOOP_VERSION)
    _record(engine, ADVISORY_VERSION)
    _record(engine, FEEDBACK_VERSION)
    _record(engine, GATEWAY_VERSION)
    return _record(engine, BRIDGE_VERSION)


def disable_ops(engine) -> dict:
    """Stop operations work without dropping tables or legacy rows.

    Connections move to ``disabled``. Queued and leased jobs are cancelled.
    Samples, assets, and incidents are left as they are.
    """
    connections_table = _qualified(engine, "connections")
    jobs_table = _qualified(engine, "ops_jobs")
    with engine.begin() as conn:
        connections = conn.execute(
            text(
                f"UPDATE {connections_table} SET status = 'disabled', updated_at = :now "
                "WHERE status <> 'disabled'"
            ),
            {"now": utcnow()},
        ).rowcount
        jobs = conn.execute(
            text(
                f"UPDATE {jobs_table} SET status = 'cancelled', last_error = 'disabled' "
                "WHERE status IN ('queued', 'leased')"
            )
        ).rowcount
    return {"connectionsDisabled": connections or 0, "jobsCancelled": jobs or 0}


def rollback_ops_foundations(engine) -> str:
    """Drop operations extension tables. Legacy v1 rows stay."""
    _execute_script(engine, "014_ops_studio_rollback.sql")
    _execute_script(engine, "013_ops_gateway_rollback.sql")
    _execute_script(engine, "012_ops_feedback_rollback.sql")
    _execute_script(engine, "011_ops_advisory_rollback.sql")
    _execute_script(engine, "007_ops_analysis_rollback.sql")
    _execute_script(engine, "006_ops_topology_rollback.sql")
    _execute_script(engine, "004_ops_simulator_rollback.sql")
    _execute_script(engine, "003_ops_ingest_rollback.sql")
    _execute_script(engine, "002_ops_foundations_rollback.sql")
    return "rolled_back"


def migration_versions(db: Session) -> list[str]:
    from app.v1.ops.models import SchemaMigration

    rows = db.scalars(select_versions(SchemaMigration)).all()
    return list(rows)


def select_versions(model):
    from sqlalchemy import select

    return select(model.version).order_by(model.version)
