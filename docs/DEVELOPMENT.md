# Development Guide

## Local Commands

```sh
npm install
npm run dev
npm run build
```

## Recommended Structure

```text
src/
  api/
  assets/
  components/
    layout/
    tables/
    ui/
  features/
    auth/
    dashboard/
    deliveries/
    hubs/
    merchants/
    orders/
    returns/
    settlements/
  router/
  stores/
  styles/
  types/
```

## Environment

```text
VITE_SEQUO_API_BASE_URL=http://localhost:8080
```

Production:

```text
VITE_SEQUO_API_BASE_URL=https://api.sequoservice.com
```

The build exposes the API origin, release labels, and optional Google web client ID. Keep signing keys, provider credentials, passwords, and tokens in the API environment.

## API Client Requirements

- Attach `Authorization: Bearer <accessToken>` to protected calls.
- Send `Content-Type: application/json`.
- Use idempotency keys for retryable mutating workflows where required.
- Keep refresh tokens in a secure storage strategy appropriate to the final app environment.
- Centralize `401`, `403`, and `429` handling.

## Admin workspace updates

The former 30-second timer called the same handler as the page Refresh button. That handler reloaded the page data listed below and sent a refresh signal to mounted child panels. The signal could reach lists hidden behind a detail pane. A successful save also called that handler.

| Former timer coverage | Data the timer reached |
| --- | --- |
| Overview | Total orders, the seven-day order chart, recent orders, merchant packages waiting and ready for pickup, active and problem deliveries, paused riders, delayed and problem relay parcels, returns awaiting handoff, payout candidates, and the last sync time. |
| Orders and Deliveries | Order list or merchant preparation queue, delivery queue, delivery reports and preparation counts, and the open tool such as order details, cancellations, delivery history, or resolution. |
| Relay points | Parcel summary and assessed storage fee count, open parcel tools, and either the open hub switcher with available, occupied, broken, and paused counts or the selected locker grid. |
| Merchants, Users, Catalog, and Riders | Current merchant and user directory results, the active catalog search or listings, rider roster and directory, and any open account, product, or rider control. Roster cards count all, available, assigned, and incident riders. |
| Cooperatives, Negotiations, and Benefits | Directory results, open record and grouped-order controls, and the plan or benefits policy panel. The directory remained mounted behind these screens. |
| Payments, Commissions, and Settings | Payment provider updates or merchant payouts when open, standard and custom commission rates, active delivery pricing and business rules, and the open tool. |
| Notifications and Activity | The notification inbox or activity journal and any open related tool. |
| Partner application counts | Pending merchant, rider, and hub totals for eligible reviewers. The same totals appear in the sidebar, the Add partner action, and the onboarding panel. |

Payment investigations, returns, the standalone grouped-delivery workspace, finance records, commission override lookup, the onboarding queue, and create forms relied on their own loading or readback.

### Current update rules

- `ORDERS` updates the visible orders list, preparation queue, or order and cancellation tools. `DELIVERIES` updates the visible queue, delivery details and reports, grouped deliveries, the rider roster or directory, or the open rider details, availability, dispatch history, or delivery history. `LOCKERS` updates visible hub, locker, or relay parcel data. `DASHBOARD` updates the overview totals and attention cards or the Operational monitoring tool. The dashboard chart and recent orders use `ORDERS`.
- Cooperatives and Settings, along with other screens without their own change event, load on open and keep their manual refresh and post-save readback. Grouped deliveries within Cooperatives still uses the delivery event. A live view also catches up at the first subscription or when returning from a detail screen. The active view catches up once after reconnect or after the tab has been hidden for at least 60 seconds. Draft-only forms wait for an explicit action.
- A visible live view can retry quietly every 90 seconds while its WebSocket is disconnected and the browser has network access. The fallback stops when the socket reconnects, the view changes to a non-live screen, or the tab is hidden. Background reads retain the last successful data on error.
- For eligible reviewers, pending application counts load at sign-in, on opening Merchants, Riders, Relay points, or onboarding, after a relevant save, on explicit refresh, and during catch-up.
- Session token renewal and QR and email sign-in timers run independently of workspace updates. A status that changes only with server time, such as a scheduled rider pause ending, is recalculated on the next read.

To check the idle behavior, open a live view with the browser Network panel visible and wait for its WebSocket subscription. Clear the captured requests and leave the tab visible and idle for at least 70 seconds. Filter for Fetch/XHR and check for a quiet workspace trace across both 30-second marks. A session renewal or a read prompted by a real change can still appear.

## Suggested First Implementation

1. Login page.
2. Auth store.
3. Protected app layout.
4. Overview dashboard from `/api/admin/monitoring/operations`.
5. Delivery missions table.
6. Hub/relay table.
7. Returns table.
8. Safe action modal component.
