# API contract audit (v1)

Generated 2026-12-02 by `scripts/audit-api-contracts.ts` from 673 real responses of 211 v1 routes recorded during the test suite. Legacy routes are not audited: they keep the PHP shapes on purpose. Tracker R-A1.

| Rule | Findings |
| --- | --- |
| success envelope | 0 |
| error envelope | 0 |
| paging meta | 0 |
| money is a number | 0 |
| date or time in another format | 0 |

## Date and time shapes in use

| Shape | Fields (sample) |
| --- | --- |
| `YYYY-MM-DD HH:mm:ss` | 111 — `POST /api/v1/admin/staff data.staff.createdAt`, `GET /api/v1/admin/staff data[].lastLoginAt`, `GET /api/v1/admin/staff data[].createdAt` |
| `YYYY-MM-DD` | 62 — `GET /api/v1/admin/draws data[].drawDate`, `GET /api/v1/admin/banners data[].startDate`, `GET /api/v1/admin/banners data[].endDate` |
| `HH:mm:ss` | 61 — `GET /api/v1/admin/draws data[].startTime`, `GET /api/v1/admin/draws data[].endTime`, `GET /api/v1/admin/draws data[].drawTime` |

All date-times are India time without an offset (decision R-E3 open: ISO 8601 with `+05:30`).

No deviations found.
