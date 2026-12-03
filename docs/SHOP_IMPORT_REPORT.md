# Shop data import — report

Generated 2026-12-03 by `scripts/import-shop-dump.ts` (**applied**) from `u726773703_lottery.sql`. No mobile numbers or device ids are shown. Tracker P4-S0, PENDING_WORK_PLAN.md §2.

|                                                  | Count                                                    |
| ------------------------------------------------ | -------------------------------------------------------- |
| Regions                                          | 6 (+1 inactive "No region (old system)")                 |
| Areas                                            | 13                                                       |
| Shops: current                                   | 19 (active 14)                                           |
| Shops: only in shops_backup (imported inactive)  | 10                                                       |
| Shops: ids found nowhere (inactive placeholders) | 6                                                        |
| Device id length of current shops (R-E5)         | {"4":1,"6":18} (characters: shops)                       |
| Code length of current shops                     | {"3":19} (characters: shops)                             |
| Digit draws with tickets                         | 1156 (with a result: 914)                                |
| Kubera draws with tickets                        | 169 (with a result: 145)                                 |
| Digit ticket lines                               | 205340 — sales ₹1,16,39,987.00, winnings ₹7,84,15,550.00 |
| Kubera ticket lines                              | 2993 — sales ₹5,31,037.00, winnings ₹3,36,500.00         |

## Per shop

| Old id | Code | Kept as              | Lines | Sales (₹)    | Winnings (₹)   |
| ------ | ---- | -------------------- | ----- | ------------ | -------------- |
| 14     | WE3  | inactive (removed)   | 28832 | 21,09,618.00 | 3,61,250.00    |
| 24     | MNL  | active               | 34674 | 19,65,721.00 | 14,17,150.00   |
| 16     | SKN  | inactive (removed)   | 31037 | 13,34,353.00 | 5,01,700.00    |
| 30     | TSC  | active               | 12042 | 8,59,156.00  | 5,88,550.00    |
| 29     | X29  | inactive placeholder | 9956  | 7,23,616.00  | 4,62,350.00    |
| 5      | KAR  | inactive (removed)   | 6247  | 7,15,822.00  | 3,98,900.00    |
| 3      | X3   | inactive (removed)   | 14375 | 6,72,037.00  | 4,21,500.00    |
| 6      | PRI  | inactive (removed)   | 14241 | 6,34,389.00  | 7,02,39,450.00 |
| 26     | X26  | inactive placeholder | 13945 | 5,34,402.00  | 3,42,600.00    |
| 19     | QWE  | inactive (removed)   | 7173  | 4,87,472.00  | 2,89,300.00    |
| 4      | X4   | inactive placeholder | 7835  | 4,80,902.00  | 28,64,000.00   |
| 21     | KMC  | inactive             | 6447  | 4,10,091.00  | 1,58,550.00    |
| 34     | SCH  | active               | 3804  | 2,83,195.00  | 1,94,750.00    |
| 22     | MUR  | active               | 3009  | 2,08,731.00  | 1,13,300.00    |
| 20     | LVP  | active               | 3678  | 1,54,749.00  | 1,23,350.00    |
| 38     | NLK  | active               | 3714  | 1,43,348.00  | 50,700.00      |
| 1      | X1   | inactive placeholder | 2620  | 1,42,698.00  | 62,350.00      |
| 33     | RRT  | inactive             | 627   | 70,235.00    | 33,500.00      |
| 37     | KKL  | active               | 948   | 66,324.00    | 21,800.00      |
| 32     | DRN  | inactive             | 1258  | 64,031.00    | 56,550.00      |
| 2      | SSS  | active               | 363   | 21,492.00    | 100.00         |
| 28     | FCI  | active               | 264   | 18,500.00    | 1,250.00       |
| 8      | X8   | inactive placeholder | 125   | 13,833.00    | 0.00           |
| 17     | USE  | inactive (removed)   | 289   | 13,680.00    | 6,250.00       |
| 31     | TSP  | inactive             | 242   | 12,100.00    | 18,750.00      |
| 36     | X36  | inactive placeholder | 290   | 10,390.00    | 23,100.00      |
| 10     | KUB  | active               | 101   | 5,908.00     | 0.00           |
| 13     | KAL  | active               | 82    | 5,726.00     | 0.00           |
| 9      | EZH  | active               | 46    | 5,220.00     | 300.00         |
| 27     | PRO  | inactive             | 49    | 2,175.00     | 250.00         |
| 11     | NSW  | inactive (removed)   | 20    | 1,110.00     | 450.00         |
| 12     | SUR  | active               | 0     | 0.00         | 0.00           |
| 23     | MRI  | active               | 0     | 0.00         | 0.00           |
| 15     | RG2  | inactive (removed)   | 0     | 0.00         | 0.00           |
| 18     | ASD  | inactive (removed)   | 0     | 0.00         | 0.00           |

## Problems

- Shop old id 3: code SSS already used by old id 2; given X3
- Shop old id 5: mobile missing, invalid or used by old id 22; imported without a usable mobile
- Shop old id 6: mobile missing, invalid or used by old id 24; imported without a usable mobile
- Shop old id 21: mobile missing, invalid or used by old id 16; imported without a usable mobile

## Flagged for checking (S0-c)

- Old shop 6: winnings more than 10× sales; imported as recorded, marked in its status reason

## Region prices that differ from the old admin table (D10)

Written as region price overrides with `--apply`, except rows held for confirmation (5× the admin price or more).

| Region (old id) | Lottery   | Game           | Admin price | Region price |
| --------------- | --------- | -------------- | ----------- | ------------ |
| region 3        | lottery 6 | 1D             | 13          | 11           |
| region 3        | lottery 6 | 2D             | 13          | 11           |
| region 3        | lottery 7 | 1D             | 13          | 11           |
| region 3        | lottery 7 | 2D             | 13          | 11           |
| region 3        | lottery 8 | 1D             | 13          | 11           |
| region 3        | lottery 8 | 2D             | 13          | 11           |
| region 3        | lottery 6 | 3D 3D Diamond  | 60          | 53           |
| region 3        | lottery 6 | 3D 3D Platinum | 30          | 26.5         |
| region 3        | lottery 7 | 3D 3D Diamond  | 60          | 53           |
| region 3        | lottery 7 | 3D 3D Platinum | 30          | 26.5         |
| region 3        | lottery 8 | 3D 3D Diamond  | 60          | 53           |
| region 3        | lottery 8 | 3D 3D Platinum | 30          | 26.5         |
| region 4        | lottery 6 | 3D 3D Diamond  | 60          | 70           |
| region 4        | lottery 6 | 3D 3D Platinum | 30          | 35           |
| region 4        | lottery 7 | 3D 3D Diamond  | 60          | 70           |
| region 4        | lottery 7 | 3D 3D Platinum | 30          | 35           |
| region 4        | lottery 8 | 3D 3D Diamond  | 60          | 70           |
| region 4        | lottery 8 | 3D 3D Platinum | 30          | 35           |
| region 3        | lottery 6 | 4D 4d diamond  | 120         | 1000         |
| region 3        | lottery 6 | 4D 4d platinum | 25          | 20           |
| region 3        | lottery 7 | 4D 4d Diamond  | 25          | 20           |
| region 3        | lottery 8 | 4D 4D Diamond  | 25          | 20           |

Held for confirmation: region 3 lottery 6 4D 4d diamond ₹1000.

## Region price overrides written (D10)

- Written: region 3 lottery 6 1D ₹11 (region id 86, tier id 0)
- Written: region 3 lottery 6 2D ₹11 (region id 86, tier id 0)
- Written: region 3 lottery 7 1D ₹11 (region id 86, tier id 0)
- Written: region 3 lottery 7 2D ₹11 (region id 86, tier id 0)
- Written: region 3 lottery 8 1D ₹11 (region id 86, tier id 0)
- Written: region 3 lottery 8 2D ₹11 (region id 86, tier id 0)
- Written: region 3 lottery 6 3D 3D Diamond ₹53 (region id 86, tier id 7)
- Written: region 3 lottery 6 3D 3D Platinum ₹26.5 (region id 86, tier id 8)
- Written: region 3 lottery 7 3D 3D Diamond ₹53 (region id 86, tier id 9)
- Written: region 3 lottery 7 3D 3D Platinum ₹26.5 (region id 86, tier id 10)
- Written: region 3 lottery 8 3D 3D Diamond ₹53 (region id 86, tier id 11)
- Written: region 3 lottery 8 3D 3D Platinum ₹26.5 (region id 86, tier id 20)
- Written: region 4 lottery 6 3D 3D Diamond ₹70 (region id 29, tier id 7)
- Written: region 4 lottery 6 3D 3D Platinum ₹35 (region id 29, tier id 8)
- Written: region 4 lottery 7 3D 3D Diamond ₹70 (region id 29, tier id 9)
- Written: region 4 lottery 7 3D 3D Platinum ₹35 (region id 29, tier id 10)
- Written: region 4 lottery 8 3D 3D Diamond ₹70 (region id 29, tier id 11)
- Written: region 4 lottery 8 3D 3D Platinum ₹35 (region id 29, tier id 20)
- Held for confirmation: region 3 lottery 6 4D 4d diamond ₹1000 (admin ₹120)
- Not written: region 3 lottery 6 4D 4d platinum ₹20 — this database has no admin tier of that type
- Written: region 3 lottery 7 4D 4d Diamond ₹20 (region id 86, tier id 8)
- Written: region 3 lottery 8 4D 4D Diamond ₹20 (region id 86, tier id 9)

## Rollback record

Highest ids before this run: {"api_shop_regions":29,"api_shop_areas":15,"api_shops":28,"api_shop_price_overrides":0}. Rows above these ids were added by the import; existing rows linked to an old id (negative = region): [-29,27] — set their legacy_id back to NULL. The history tables are removed with the migration 20261203_000007 rollback.

Applied: 205340 of 205340 digits lines written or already present.
Applied: 2993 of 2993 kubera lines written or already present.
