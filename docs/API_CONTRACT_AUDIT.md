# API contract audit (v1)

Generated 2026-12-04 by `scripts/audit-api-contracts.ts` from 650 real responses of 212 v1 routes recorded during the test suite. Legacy routes are not audited: they keep the PHP shapes on purpose. Tracker R-A1.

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
| `YYYY-MM-DD` | 65 — `GET /api/v1/digit-games data[].drawDate`, `GET /api/v1/digit-games/:subCategoryId/draws data[].drawDate`, `GET /api/v1/kubera-games/active data.drawDate` |
| `HH:mm:ss` | 64 — `GET /api/v1/digit-games data[].drawTime`, `GET /api/v1/digit-games/:subCategoryId/draws data[].drawTime`, `GET /api/v1/kubera-games/active data.drawTime` |
| `YYYY-MM-DD HH:mm:ss` | 112 — `GET /api/v1/digit-games data[].booking.opensAt`, `GET /api/v1/digit-games data[].booking.closesAt`, `GET /api/v1/digit-games/:subCategoryId/draws data[].booking.opensAt` |

All date-times are India time without an offset (decision R-E3 open: ISO 8601 with `+05:30`).

No deviations found.
