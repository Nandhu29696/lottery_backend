# Prize table payback review

Generated 2026-11-18 by `scripts/payback-review.ts` from the database in `.env`. Read-only: no table was changed.

Target: 70 % of sales paid back as winnings on average (decision D2; per game: 1D 70 %, 2D 70 %, 3D 70 %, 4D 70 %, KUBERA 70 %). Payback = expected prize ÷ ticket price when every result is equally likely; 3D / 4D pay the highest matching tier only. Agent commission comes out of the house share.

**23 tables, 106 games: 45 above the target, 42 on target (within 5 points under), 19 further below.**

Proposed prizes keep the ticket price and scale every prize of the game by the same factor, rounded down to round figures. **Nothing is applied until the owner approves** (D3); games below the target are listed for information.

**Agent tables, 1D / 2D / Kubera:** settlement pays an agent's customers the **admin** prize for these games (as PHP did); the agent table's own prize amounts are shown to customers in the app but not paid. So those rows use the admin prize against the agent's price, and the proposal is the lowest ticket price that keeps payback within the target (or follows from approving the admin prizes).

| Owner | Lottery | Game | Price | Prizes paid | Payback | Status | Proposal | Payback after |
| --- | --- | --- | ---: | --- | ---: | --- | --- | ---: |
| Admin defaults | kerala lottery | 1D | ₹13 | ₹100 | 76.9 % | 🔴 above | Prizes ₹91 | 70 % |
| Admin defaults | kerala lottery | 2D | ₹13 | ₹1,000 | 76.9 % | 🔴 above | Prizes ₹910 | 70 % |
| Admin defaults | kerala lottery | 3D 3d diamond | ₹70 | ₹30,000 / ₹1,000 / ₹100 | 68.6 % | 🟢 on target |  |  |
| Admin defaults | kerala lottery | 3D platinum | ₹35 | ₹15,000 / ₹500 / ₹50 | 68.6 % | 🟢 on target |  |  |
| Admin defaults | kerala lottery | 4D 4d diamond | ₹120 | ₹5,00,000 / ₹10,000 / ₹1,000 / ₹100 | 64.2 % | 🟡 below |  |  |
| Admin defaults | Dear lottery | 1D | ₹13 | ₹100 | 76.9 % | 🔴 above | Prizes ₹91 | 70 % |
| Admin defaults | Dear lottery | 2D | ₹13 | ₹1,000 | 76.9 % | 🔴 above | Prizes ₹910 | 70 % |
| Admin defaults | Dear lottery | 3D 3d diamond | ₹70 | ₹30,000 / ₹1,000 / ₹100 | 68.6 % | 🟢 on target |  |  |
| Admin defaults | Dear lottery | 3D platinum | ₹35 | ₹15,000 / ₹500 / ₹50 | 68.6 % | 🟢 on target |  |  |
| Admin defaults | Dear lottery | 4D 4d diamond | ₹25 | ₹1,00,000 / ₹10,000 / ₹1,000 / ₹100 | 148 % | 🔴 above | Prizes ₹47,000 / ₹4,700 / ₹470 / ₹47 | 69.6 % |
| Admin defaults | shurabi lottery | 1D | ₹13 | ₹100 | 76.9 % | 🔴 above | Prizes ₹91 | 70 % |
| Admin defaults | shurabi lottery | 2D | ₹13 | ₹1,000 | 76.9 % | 🔴 above | Prizes ₹910 | 70 % |
| Admin defaults | shurabi lottery | 3D 3d diamond | ₹70 | ₹30,000 / ₹1,000 / ₹100 | 68.6 % | 🟢 on target |  |  |
| Admin defaults | shurabi lottery | 3D platinum | ₹35 | ₹15,000 / ₹500 / ₹50 | 68.6 % | 🟢 on target |  |  |
| Admin defaults | shurabi lottery | 4D 4d diamond | ₹25 | ₹1,00,000 / ₹0 / ₹0 / ₹0 | 40 % | 🟡 below |  |  |
| Agent 5 (deleted) | kerala lottery | 1D | ₹13 | ₹100 (admin prize) | 76.9 % | 🔴 above | Price ₹15 | 66.7 % |
| Agent 5 (deleted) | kerala lottery | 2D | ₹13 | ₹1,000 (admin prize) | 76.9 % | 🔴 above | Price ₹15 | 66.7 % |
| Agent 5 (deleted) | kerala lottery | 3D 3d diamond | ₹70 | ₹30,000 / ₹1,000 / ₹100 | 68.6 % | 🟢 on target |  |  |
| Agent 5 (deleted) | kerala lottery | 3D platinum | ₹35 | ₹15,000 / ₹500 / ₹50 | 68.6 % | 🟢 on target |  |  |
| Agent 5 (deleted) | kerala lottery | 4D 4d diamond | ₹120 | ₹5,00,000 / ₹10,000 / ₹1,000 / ₹100 | 64.2 % | 🟡 below |  |  |
| Mahesh Agent | kerala lottery | 1D | ₹14 | ₹100 (admin prize) | 71.4 % | 🔴 above | Price ₹15 | 66.7 % |
| Mahesh Agent | kerala lottery | 2D | ₹14 | ₹1,000 (admin prize) | 71.4 % | 🔴 above | Price ₹15 | 66.7 % |
| Mahesh Agent | kerala lottery | 3D tier 1 | ₹80 | ₹30,000 / ₹1,000 / ₹100 | 60 % | 🟡 below |  |  |
| Mahesh Agent | kerala lottery | 4D tier 1 | ₹120 | ₹1,00,000 / ₹10,000 / ₹1,000 / ₹100 | 30.8 % | 🟡 below |  |  |
| Mahesh Agent | Dear lottery | 1D | ₹15 | ₹100 (admin prize) | 66.7 % | 🟢 on target |  |  |
| Mahesh Agent | Dear lottery | 2D | ₹15 | ₹1,000 (admin prize) | 66.7 % | 🟢 on target |  |  |
| Mahesh Agent | Dear lottery | 3D 3d diamond | ₹70 | ₹30,000 / ₹1,000 / ₹100 | 68.6 % | 🟢 on target |  |  |
| Mahesh Agent | Dear lottery | 3D platinum | ₹35 | ₹15,000 / ₹500 / ₹50 | 68.6 % | 🟢 on target |  |  |
| Mahesh Agent | Dear lottery | 4D 4d diamond | ₹25 | ₹1,00,000 / ₹10,000 / ₹1,000 / ₹100 | 148 % | 🔴 above | Prizes ₹47,000 / ₹4,700 / ₹470 / ₹47 | 69.6 % |
| Great khali | kerala lottery | 1D | ₹13 | ₹100 (admin prize) | 76.9 % | 🔴 above | Price ₹15 | 66.7 % |
| Great khali | kerala lottery | 2D | ₹13 | ₹1,000 (admin prize) | 76.9 % | 🔴 above | Price ₹15 | 66.7 % |
| Great khali | kerala lottery | 3D 3d diamond | ₹70 | ₹30,000 / ₹1,000 / ₹100 | 68.6 % | 🟢 on target |  |  |
| Great khali | kerala lottery | 3D platinum | ₹35 | ₹15,000 / ₹500 / ₹50 | 68.6 % | 🟢 on target |  |  |
| Great khali | kerala lottery | 4D 4d diamond | ₹120 | ₹5,00,000 / ₹10,000 / ₹1,000 / ₹100 | 64.2 % | 🟡 below |  |  |
| Great khali | Dear lottery | 1D | ₹13 | ₹100 (admin prize) | 76.9 % | 🔴 above | Price ₹15 | 66.7 % |
| Great khali | Dear lottery | 2D | ₹13 | ₹1,000 (admin prize) | 76.9 % | 🔴 above | Price ₹15 | 66.7 % |
| Great khali | Dear lottery | 3D 3d diamond | ₹70 | ₹30,000 / ₹1,000 / ₹100 | 68.6 % | 🟢 on target |  |  |
| Great khali | Dear lottery | 3D platinum | ₹35 | ₹15,000 / ₹500 / ₹50 | 68.6 % | 🟢 on target |  |  |
| Great khali | Dear lottery | 4D 4d diamond | ₹25 | ₹1,00,000 / — / — / — | 40 % | 🟡 below |  |  |
| Great khali | shurabi lottery | 1D | ₹13 | ₹100 (admin prize) | 76.9 % | 🔴 above | Price ₹15 | 66.7 % |
| Great khali | shurabi lottery | 2D | ₹13 | ₹1,000 (admin prize) | 76.9 % | 🔴 above | Price ₹15 | 66.7 % |
| Great khali | shurabi lottery | 3D 3d diamond | ₹70 | ₹30,000 / ₹1,000 / ₹100 | 68.6 % | 🟢 on target |  |  |
| Great khali | shurabi lottery | 3D platinum | ₹35 | ₹15,000 / ₹500 / ₹50 | 68.6 % | 🟢 on target |  |  |
| Great khali | shurabi lottery | 4D 4d diamond | ₹25 | ₹1,00,000 / — / — / — | 40 % | 🟡 below |  |  |
| Agent 10 (deleted) | kerala lottery | 1D | ₹13 | ₹100 (admin prize) | 76.9 % | 🔴 above | Price ₹15 | 66.7 % |
| Agent 10 (deleted) | kerala lottery | 2D | ₹100 | ₹1,000 (admin prize) | 10 % | 🟡 below |  |  |
| Agent 10 (deleted) | kerala lottery | 3D 3d diamond | ₹70 | ₹30,000 / ₹1,000 / ₹100 | 68.6 % | 🟢 on target |  |  |
| Agent 10 (deleted) | kerala lottery | 3D platinum | ₹35 | ₹15,000 / ₹500 / ₹50 | 68.6 % | 🟢 on target |  |  |
| Agent 10 (deleted) | kerala lottery | 4D 4d diamond | ₹120 | ₹5,00,000 / ₹10,000 / ₹1,000 / ₹100 | 64.2 % | 🟡 below |  |  |
| Agent 10 (deleted) | Dear lottery | 1D | ₹13 | ₹100 (admin prize) | 76.9 % | 🔴 above | Price ₹15 | 66.7 % |
| Agent 10 (deleted) | Dear lottery | 2D | ₹13 | ₹1,000 (admin prize) | 76.9 % | 🔴 above | Price ₹15 | 66.7 % |
| Agent 10 (deleted) | Dear lottery | 3D 3d diamond | ₹70 | ₹28,000 / ₹1,000 / ₹100 | 65.7 % | 🟢 on target |  |  |
| Agent 10 (deleted) | Dear lottery | 3D platinum | ₹35 | ₹14,000 / ₹500 / ₹50 | 65.7 % | 🟢 on target |  |  |
| Agent 10 (deleted) | Dear lottery | 4D 4d diamond | ₹25 | ₹90,000 / — / — / — | 36 % | 🟡 below |  |  |
| Agent 10 (deleted) | shurabi lottery | 1D | ₹13 | ₹100 (admin prize) | 76.9 % | 🔴 above | Price ₹15 | 66.7 % |
| Agent 10 (deleted) | shurabi lottery | 2D | ₹13 | ₹1,000 (admin prize) | 76.9 % | 🔴 above | Price ₹15 | 66.7 % |
| Agent 10 (deleted) | shurabi lottery | 3D 3d diamond | ₹70 | ₹28,000 / ₹1,000 / ₹100 | 65.7 % | 🟢 on target |  |  |
| Agent 10 (deleted) | shurabi lottery | 3D platinum | ₹35 | ₹14,000 / ₹500 / ₹50 | 65.7 % | 🟢 on target |  |  |
| Agent 10 (deleted) | shurabi lottery | 4D 4d diamond | ₹25 | ₹90,000 / — / — / — | 36 % | 🟡 below |  |  |
| Test Agent | kerala lottery | 1D | ₹13 | ₹100 (admin prize) | 76.9 % | 🔴 above | Price ₹15 | 66.7 % |
| Test Agent | kerala lottery | 2D | ₹13 | ₹1,000 (admin prize) | 76.9 % | 🔴 above | Price ₹15 | 66.7 % |
| Test Agent | kerala lottery | 3D 3d diamond | ₹70 | ₹30,000 / ₹1,000 / ₹100 | 68.6 % | 🟢 on target |  |  |
| Test Agent | kerala lottery | 3D platinum | ₹35 | ₹15,000 / ₹500 / ₹50 | 68.6 % | 🟢 on target |  |  |
| Test Agent | kerala lottery | 4D 4d diamond | ₹120 | ₹5,00,000 / ₹10,000 / ₹1,000 / ₹100 | 64.2 % | 🟡 below |  |  |
| Test Agent | Dear lottery | 1D | ₹13 | ₹100 (admin prize) | 76.9 % | 🔴 above | Price ₹15 | 66.7 % |
| Test Agent | Dear lottery | 2D | ₹13 | ₹1,000 (admin prize) | 76.9 % | 🔴 above | Price ₹15 | 66.7 % |
| Test Agent | Dear lottery | 3D 3d diamond | ₹70 | ₹30,000 / ₹1,000 / ₹100 | 68.6 % | 🟢 on target |  |  |
| Test Agent | Dear lottery | 3D platinum | ₹35 | ₹15,000 / ₹500 / ₹50 | 68.6 % | 🟢 on target |  |  |
| Test Agent | Dear lottery | 4D 4d diamond | ₹25 | ₹1,00,000 / ₹10,000 / ₹1,000 / ₹100 | 148 % | 🔴 above | Prizes ₹47,000 / ₹4,700 / ₹470 / ₹47 | 69.6 % |
| Test Agent | shurabi lottery | 1D | ₹13 | ₹100 (admin prize) | 76.9 % | 🔴 above | Price ₹15 | 66.7 % |
| Test Agent | shurabi lottery | 2D | ₹13 | ₹1,000 (admin prize) | 76.9 % | 🔴 above | Price ₹15 | 66.7 % |
| Test Agent | shurabi lottery | 3D 3d diamond | ₹70 | ₹30,000 / ₹1,000 / ₹100 | 68.6 % | 🟢 on target |  |  |
| Test Agent | shurabi lottery | 3D platinum | ₹35 | ₹15,000 / ₹500 / ₹50 | 68.6 % | 🟢 on target |  |  |
| Test Agent | shurabi lottery | 4D 4d diamond | ₹25 | ₹1,00,000 / ₹0 / ₹0 / ₹0 | 40 % | 🟡 below |  |  |
| chilambarasan | kerala lottery | 1D | ₹13 | ₹100 (admin prize) | 76.9 % | 🔴 above | Price ₹15 | 66.7 % |
| chilambarasan | kerala lottery | 2D | ₹13 | ₹1,000 (admin prize) | 76.9 % | 🔴 above | Price ₹15 | 66.7 % |
| chilambarasan | kerala lottery | 3D 3d diamond | ₹70 | ₹30,000 / ₹1,000 / ₹100 | 68.6 % | 🟢 on target |  |  |
| chilambarasan | kerala lottery | 3D platinum | ₹35 | ₹15,000 / ₹500 / ₹50 | 68.6 % | 🟢 on target |  |  |
| chilambarasan | kerala lottery | 4D 4d diamond | ₹120 | ₹5,00,000 / ₹10,000 / ₹1,000 / ₹100 | 64.2 % | 🟡 below |  |  |
| chilambarasan | Dear lottery | 1D | ₹13 | ₹100 (admin prize) | 76.9 % | 🔴 above | Price ₹15 | 66.7 % |
| chilambarasan | Dear lottery | 2D | ₹13 | ₹1,000 (admin prize) | 76.9 % | 🔴 above | Price ₹15 | 66.7 % |
| chilambarasan | Dear lottery | 3D 3d diamond | ₹70 | ₹30,000 / ₹1,000 / ₹100 | 68.6 % | 🟢 on target |  |  |
| chilambarasan | Dear lottery | 3D platinum | ₹35 | ₹15,000 / ₹500 / ₹50 | 68.6 % | 🟢 on target |  |  |
| chilambarasan | Dear lottery | 4D 4d diamond | ₹25 | ₹1,00,000 / ₹0 / ₹0 / ₹0 | 40 % | 🟡 below |  |  |
| chilambarasan | shurabi lottery | 1D | ₹13 | ₹100 (admin prize) | 76.9 % | 🔴 above | Price ₹15 | 66.7 % |
| chilambarasan | shurabi lottery | 2D | ₹13 | ₹1,000 (admin prize) | 76.9 % | 🔴 above | Price ₹15 | 66.7 % |
| chilambarasan | shurabi lottery | 3D 3d diamond | ₹70 | ₹30,000 / ₹1,000 / ₹100 | 68.6 % | 🟢 on target |  |  |
| chilambarasan | shurabi lottery | 3D platinum | ₹35 | ₹15,000 / ₹500 / ₹50 | 68.6 % | 🟢 on target |  |  |
| chilambarasan | shurabi lottery | 4D 4d diamond | ₹25 | ₹1,00,000 / ₹0 / ₹0 / ₹0 | 40 % | 🟡 below |  |  |
| Viji | kerala lottery | 1D | ₹13 | ₹100 (admin prize) | 76.9 % | 🔴 above | Price ₹15 | 66.7 % |
| Viji | kerala lottery | 2D | ₹13 | ₹1,000 (admin prize) | 76.9 % | 🔴 above | Price ₹15 | 66.7 % |
| Viji | kerala lottery | 3D tier 1 | ₹70 | ₹30,000 / ₹1,000 / ₹100 | 68.6 % | 🟢 on target |  |  |
| Viji | kerala lottery | 3D tier 2 | ₹35 | ₹15,000 / ₹500 / ₹50 | 68.6 % | 🟢 on target |  |  |
| Viji | kerala lottery | 4D tier 1 | ₹120 | ₹5,00,000 / ₹10,000 / ₹1,000 / ₹100 | 64.2 % | 🟡 below |  |  |
| Viji | Dear lottery | 1D | ₹13 | ₹100 (admin prize) | 76.9 % | 🔴 above | Price ₹15 | 66.7 % |
| Viji | Dear lottery | 2D | ₹13 | ₹1,000 (admin prize) | 76.9 % | 🔴 above | Price ₹15 | 66.7 % |
| Viji | Dear lottery | 3D tier 1 | ₹70 | ₹30,000 / ₹1,000 / ₹100 | 68.6 % | 🟢 on target |  |  |
| Viji | Dear lottery | 3D tier 2 | ₹35 | ₹15,000 / ₹500 / ₹50 | 68.6 % | 🟢 on target |  |  |
| Viji | Dear lottery | 4D tier 1 | ₹25 | ₹1,00,000 / ₹10,000 / ₹1,000 / ₹100 | 148 % | 🔴 above | Prizes ₹47,000 / ₹4,700 / ₹470 / ₹47 | 69.6 % |
| Viji | shurabi lottery | 1D | ₹13 | ₹100 (admin prize) | 76.9 % | 🔴 above | Price ₹15 | 66.7 % |
| Viji | shurabi lottery | 2D | ₹13 | ₹1,000 (admin prize) | 76.9 % | 🔴 above | Price ₹15 | 66.7 % |
| Viji | shurabi lottery | 3D tier 1 | ₹70 | ₹30,000 / ₹1,000 / ₹100 | 68.6 % | 🟢 on target |  |  |
| Viji | shurabi lottery | 3D tier 2 | ₹35 | ₹15,000 / ₹500 / ₹50 | 68.6 % | 🟢 on target |  |  |
| Viji | shurabi lottery | 4D tier 1 | ₹25 | ₹1,00,000 / ₹0 / ₹0 / ₹0 | 40 % | 🟡 below |  |  |
| Admin defaults | Kubera Win Win | Kubera | ₹13 | ₹100 | 76.9 % | 🔴 above | Prizes ₹91 | 70 % |
| Mahesh Agent | Kubera Win Win | Kubera | ₹14 | ₹100 (admin prize) | 71.4 % | 🔴 above | Price ₹15 | 66.7 % |

Prize order: 1D, 2D and Kubera have one prize; 3D = ABC / BC / C; 4D = ABCD / BCD / CD / D.

"(deleted)" owners: price tables still in the database for agents that no longer exist (removed in PHP). Listed for completeness; whether to remove them is a separate decision.
