-- Deterministic Member 2 demo seed. Safe to re-run.
-- Apply db/migrations/001_init.sql first. Objects are schema-qualified (v1).
--
-- Site 1: site-1 / L1 / M12 / S12_VIB / L7 (7.5 mm/s, 300s active rule)
-- Site 2: site-2 / L2 / M21 / S21_VIB  (T09 cross-site isolation)
-- Personas: meena, ravi, shift-lead-a, shift-lead-b, site2-user

INSERT INTO v1.sites (id, code, name, zone, created_at) VALUES
    ('11111111-1111-4111-8111-111111111111', 'site-1', 'Site 1', 'IN-SOUTH', '2025-12-25T00:00:00Z'),
    ('22222222-2222-4222-8222-222222222222', 'site-2', 'Site 2', 'IN-NORTH', '2025-12-25T00:00:00Z')
ON CONFLICT (id) DO NOTHING;

INSERT INTO v1.users (id, subject, display_name, locale, created_at) VALUES
    ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0001', 'meena', 'Meena', 'ta', '2025-12-25T00:00:00Z'),
    ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0002', 'ravi', 'Ravi', 'ta', '2025-12-25T00:00:00Z'),
    ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0003', 'shift-lead-a', 'Shift Lead A', 'en', '2025-12-25T00:00:00Z'),
    ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0004', 'shift-lead-b', 'Shift Lead B', 'en', '2025-12-25T00:00:00Z'),
    ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0005', 'site2-user', 'Site 2 User', 'en', '2025-12-25T00:00:00Z')
ON CONFLICT (id) DO NOTHING;

INSERT INTO v1.lines (id, site_id, code, name, created_at) VALUES
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbb0001', '11111111-1111-4111-8111-111111111111', 'L1', 'Line L1', '2025-12-25T00:00:00Z'),
    ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbb0002', '22222222-2222-4222-8222-222222222222', 'L2', 'Line L2', '2025-12-25T00:00:00Z')
ON CONFLICT (id) DO NOTHING;

INSERT INTO v1.memberships (id, site_id, user_id, role, line_id, active, created_at) VALUES
    ('abababab-abab-4aba-8aba-abababab0001', '11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0001', 'operator', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbb0001', true, '2025-12-25T00:00:00Z'),
    ('abababab-abab-4aba-8aba-abababab0002', '11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0002', 'technician', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbb0001', true, '2025-12-25T00:00:00Z'),
    ('abababab-abab-4aba-8aba-abababab0003', '11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0003', 'supervisor', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbb0001', true, '2025-12-25T00:00:00Z'),
    ('abababab-abab-4aba-8aba-abababab0004', '11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0004', 'supervisor', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbb0001', true, '2025-12-25T00:00:00Z'),
    ('abababab-abab-4aba-8aba-abababab0005', '22222222-2222-4222-8222-222222222222', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0005', 'supervisor', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbb0002', true, '2025-12-25T00:00:00Z')
ON CONFLICT (id) DO NOTHING;

INSERT INTO v1.queues (id, site_id, line_id, code, name, kind, created_at) VALUES
    ('ffffffff-ffff-4fff-8fff-ffffffff0001', '11111111-1111-4111-8111-111111111111', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbb0001', 'SUP-S1', 'Site 1 Supervisor Queue', 'supervisor', '2025-12-25T00:00:00Z'),
    ('ffffffff-ffff-4fff-8fff-ffffffff0002', '11111111-1111-4111-8111-111111111111', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbb0001', 'MAINT-L1', 'Line L1 Maintenance', 'maintenance', '2025-12-25T00:00:00Z'),
    ('ffffffff-ffff-4fff-8fff-ffffffff0003', '22222222-2222-4222-8222-222222222222', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbb0002', 'SUP-S2', 'Site 2 Supervisor Queue', 'supervisor', '2025-12-25T00:00:00Z'),
    ('ffffffff-ffff-4fff-8fff-ffffffff0004', '22222222-2222-4222-8222-222222222222', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbb0002', 'MAINT-L2', 'Line L2 Maintenance', 'maintenance', '2025-12-25T00:00:00Z')
ON CONFLICT (id) DO NOTHING;

INSERT INTO v1.assets (id, site_id, line_id, code, state, created_at) VALUES
    ('cccccccc-cccc-4ccc-8ccc-cccccccc0001', '11111111-1111-4111-8111-111111111111', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbb0001', 'M12', 'nominal', '2025-12-25T00:00:00Z'),
    ('cccccccc-cccc-4ccc-8ccc-cccccccc0002', '22222222-2222-4222-8222-222222222222', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbb0002', 'M21', 'nominal', '2025-12-25T00:00:00Z')
ON CONFLICT (id) DO NOTHING;

INSERT INTO v1.signals (id, site_id, asset_id, code, metric, unit, stale_after_s, created_at) VALUES
    ('dddddddd-dddd-4ddd-8ddd-dddddddd0001', '11111111-1111-4111-8111-111111111111', 'cccccccc-cccc-4ccc-8ccc-cccccccc0001', 'S12_VIB', 'vibration', 'mm/s', 15, '2025-12-25T00:00:00Z'),
    ('dddddddd-dddd-4ddd-8ddd-dddddddd0002', '22222222-2222-4222-8222-222222222222', 'cccccccc-cccc-4ccc-8ccc-cccccccc0002', 'S21_VIB', 'vibration', 'mm/s', 15, '2025-12-25T00:00:00Z')
ON CONFLICT (id) DO NOTHING;

INSERT INTO v1.limits (id, site_id, signal_id, code, revision, value, approved_by, created_at) VALUES
    ('eeeeeeee-eeee-4eee-8eee-eeeeeeee0001', '11111111-1111-4111-8111-111111111111', 'dddddddd-dddd-4ddd-8ddd-dddddddd0001', 'L7', 1, 7.5, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0003', '2025-12-25T00:00:00Z'),
    ('eeeeeeee-eeee-4eee-8eee-eeeeeeee0002', '22222222-2222-4222-8222-222222222222', 'dddddddd-dddd-4ddd-8ddd-dddddddd0002', 'L21', 1, 7.5, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0005', '2025-12-25T00:00:00Z')
ON CONFLICT (id) DO NOTHING;

-- Sample inventory: fixed vibration observations. Duplicates cannot advance a timer.
INSERT INTO v1.samples (id, site_id, signal_id, event_id, observed_at, value, quality, created_at) VALUES
    ('19191919-1919-4191-8191-191919190001', '11111111-1111-4111-8111-111111111111', 'dddddddd-dddd-4ddd-8ddd-dddddddd0001', 'EVT-S12-001', '2026-01-01T09:00:00Z', 3.2, 'good', '2025-12-25T00:00:00Z'),
    ('19191919-1919-4191-8191-191919190002', '11111111-1111-4111-8111-111111111111', 'dddddddd-dddd-4ddd-8ddd-dddddddd0001', 'EVT-S12-002', '2026-01-01T09:00:10Z', 8.1, 'good', '2025-12-25T00:00:00Z'),
    ('19191919-1919-4191-8191-191919190003', '22222222-2222-4222-8222-222222222222', 'dddddddd-dddd-4ddd-8ddd-dddddddd0002', 'EVT-S21-001', '2026-01-01T09:00:00Z', 2.4, 'good', '2025-12-25T00:00:00Z')
ON CONFLICT (id) DO NOTHING;

-- Approved lesson carries the repair history. A separate lesson is retired.
INSERT INTO v1.lessons (
    id, site_id, asset_id, author_id, consent_at, revision, body, repair_refs, reviewer_id, status, retired_at, created_at
) VALUES (
    '12121212-1212-4121-8121-121212120001',
    '11111111-1111-4111-8111-111111111111',
    'cccccccc-cccc-4ccc-8ccc-cccccccc0001',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0002',
    '2025-10-20T00:00:00Z',
    1,
    'Sustained vibration above the saved limit on M12 was previously traced to a loose drive-end bearing locknut. Re-torque and re-grease before the shaft scores.',
    '[{"repairId":"REP-M12-BEARING","assetCode":"M12","summary":"Drive-end bearing locknut re-torqued and re-greased after sustained vibration.","performedAt":"2025-10-15T09:30:00Z"}]'::jsonb,
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0003',
    'approved',
    NULL,
    '2025-12-25T00:00:00Z'
), (
    '12121212-1212-4121-8121-121212120002',
    '11111111-1111-4111-8111-111111111111',
    'cccccccc-cccc-4ccc-8ccc-cccccccc0001',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0002',
    '2025-10-01T00:00:00Z',
    1,
    'Withdrawn note: unverified guess that the coolant pump caused the vibration.',
    '[]'::jsonb,
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0003',
    'retired',
    '2025-11-01T00:00:00Z',
    '2025-12-25T00:00:00Z'
)
ON CONFLICT (id) DO NOTHING;

-- Half-open L1 windows. 08:00 belongs to Shift B. 16:00 has no owner.
INSERT INTO v1.assignments (id, site_id, line_id, queue_id, owner_id, starts_at, ends_at, created_at) VALUES
    ('18181818-1818-4181-8181-181818180001', '11111111-1111-4111-8111-111111111111', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbb0001', 'ffffffff-ffff-4fff-8fff-ffffffff0002', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0003', '2026-01-01T00:00:00Z', '2026-01-01T08:00:00Z', '2025-12-25T00:00:00Z'),
    ('18181818-1818-4181-8181-181818180002', '11111111-1111-4111-8111-111111111111', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbb0001', 'ffffffff-ffff-4fff-8fff-ffffffff0002', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0004', '2026-01-01T08:00:00Z', '2026-01-01T16:00:00Z', '2025-12-25T00:00:00Z'),
    ('18181818-1818-4181-8181-181818180003', '11111111-1111-4111-8111-111111111111', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbb0001', 'ffffffff-ffff-4fff-8fff-ffffffff0002', NULL, '2026-01-01T16:00:00Z', '2026-01-02T00:00:00Z', '2025-12-25T00:00:00Z'),
    ('18181818-1818-4181-8181-181818180004', '22222222-2222-4222-8222-222222222222', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbb0002', 'ffffffff-ffff-4fff-8fff-ffffffff0004', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0005', '2026-01-01T00:00:00Z', '2026-01-02T00:00:00Z', '2025-12-25T00:00:00Z')
ON CONFLICT (id) DO NOTHING;

INSERT INTO v1.agents (id, site_id, asset_id, active_version_id, status, created_at) VALUES
    ('13131313-1313-4131-8131-131313130001', '11111111-1111-4111-8111-111111111111', 'cccccccc-cccc-4ccc-8ccc-cccccccc0001', NULL, 'active', '2025-12-25T00:00:00Z')
ON CONFLICT (id) DO NOTHING;

-- One active rule: M12 vibration above L7 for 300 seconds.
INSERT INTO v1.versions (
    id, site_id, agent_id, number, author_id, limit_id, duration_s, actions, status, created_at
) VALUES (
    '14141414-1414-4141-8141-141414140001',
    '11111111-1111-4111-8111-111111111111',
    '13131313-1313-4131-8131-131313130001',
    1,
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0002',
    'eeeeeeee-eeee-4eee-8eee-eeeeeeee0001',
    300,
    '["history", "ticket", "alert"]'::jsonb,
    'active',
    '2025-12-25T00:00:00Z'
)
ON CONFLICT (id) DO NOTHING;

UPDATE v1.agents
SET active_version_id = '14141414-1414-4141-8141-141414140001'
WHERE id = '13131313-1313-4131-8131-131313130001'
  AND active_version_id IS NULL;

INSERT INTO v1.replays (id, site_id, version_id, fixture_id, result, evidence, created_at) VALUES (
    '15151515-1515-4151-8151-151515150001',
    '11111111-1111-4111-8111-111111111111',
    '14141414-1414-4141-8141-141414140001',
    'suite',
    'passed',
    '{"externalWrites":0}'::jsonb,
    '2025-12-25T00:00:00Z'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO v1.reviews (id, site_id, version_id, reviewer_id, decision, reason, decided_at, created_at) VALUES (
    '16161616-1616-4161-8161-161616160001',
    '11111111-1111-4111-8111-111111111111',
    '14141414-1414-4141-8141-141414140001',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0003',
    'approve',
    'Active rule: M12 vibration above L7 for 300 seconds.',
    '2025-12-20T00:00:00Z',
    '2025-12-25T00:00:00Z'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO v1.rule_state (id, site_id, version_id, last_event_at, high_since, armed, created_at) VALUES (
    '17171717-1717-4171-8171-171717170001',
    '11111111-1111-4111-8111-111111111111',
    '14141414-1414-4141-8141-141414140001',
    NULL,
    NULL,
    true,
    '2025-12-25T00:00:00Z'
)
ON CONFLICT (id) DO NOTHING;
