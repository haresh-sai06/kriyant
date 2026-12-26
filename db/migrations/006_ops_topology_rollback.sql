-- Drop Phase 06 structural tables only. Edges from 002 and samples stay until their own rollback.

DROP TABLE IF EXISTS v1.topology_placements;
DROP TABLE IF EXISTS v1.topology_heads;
