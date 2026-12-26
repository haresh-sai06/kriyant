-- Reverse 005_ops_discovery.sql. Drops the approval table only.
-- Added columns on existing tables are left in place so a forward re-apply stays safe.

DROP TABLE IF EXISTS v1.ops_approvals;
