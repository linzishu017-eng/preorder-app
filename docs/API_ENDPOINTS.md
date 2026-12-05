# Endpoint index

Generated from openapi.yaml. All routes are relative to /api.

| Method | Route | Purpose | Release |
|---|---|---|---|
| GET | `/health` | Check API availability | core |
| GET | `/attachments/{id}/content` | Download owned bytes with Bearer token and signed access URL | core |
| POST | `/auth/register` | Register | core |
| POST | `/auth/login` | Login | core |
| POST | `/auth/forgot-password` | Forgot password | core |
| POST | `/auth/reset-password` | Reset password | core |
| GET | `/auth/csrf` | Recover CSRF token after page reload | core |
| POST | `/auth/refresh` | Rotate refresh token | core |
| POST | `/auth/logout` | Revoke session and clear refresh cookie | core |
| GET | `/me` | Read current profile | core |
| PATCH | `/me` | Update current profile | core |
| POST | `/me/password` | Change password and revoke all sessions | core |
| GET | `/me/preferences` | Read preferences | core |
| PATCH | `/me/preferences` | Update preferences | core |
| GET | `/products` | List products | core |
| POST | `/products` | Create product | core |
| GET | `/products/{id}` | Read product | core |
| PATCH | `/products/{id}` | Update product | core |
| POST | `/products/{id}/archive` | Archive product | core |
| POST | `/products/{id}/restore` | Restore product | core |
| GET | `/sellers` | List sellers | core |
| POST | `/sellers` | Create seller | core |
| GET | `/sellers/{id}` | Read seller | core |
| PATCH | `/sellers/{id}` | Update seller | core |
| POST | `/sellers/{id}/archive` | Archive seller | core |
| POST | `/sellers/{id}/restore` | Restore seller | core |
| GET | `/sellers/{id}/summary` | Read seller statistics | core |
| GET | `/preorders` | List preorders | core |
| POST | `/preorders` | Create preorder and optional initial payment atomically | core |
| GET | `/preorders/{id}` | Read preorder and calculated balance | core |
| PATCH | `/preorders/{id}` | Update nonfinancial order metadata | core |
| POST | `/preorders/{id}/pricing-corrections` | Correct prices and fees before any receipt or shipment | core |
| POST | `/preorders/{id}/goods-status` | Update merchant progress | core |
| POST | `/preorders/{id}/cancel` | Cancel an unreceived preorder with optional immediate refund | core |
| POST | `/preorders/{id}/settlement` | Correct cancellation settlement | core |
| POST | `/preorders/{id}/payments` | Record payment; overpayments are allowed | core |
| GET | `/preorders/{id}/payments` | List payments | core |
| POST | `/preorders/{id}/refunds` | Record a positive refund amount | core |
| GET | `/payments` | List payments | core |
| GET | `/payments/{id}` | Read an owned ledger entry | core |
| POST | `/payments/{id}/void` | Void ledger entry with audit history | core |
| POST | `/payments/{id}/corrections` | Void and replace PAYMENT atomically | core |
| POST | `/refunds/{id}/corrections` | Void and replace REFUND atomically | core |
| GET | `/preorders/{id}/shipments` | List shipments | core |
| POST | `/preorders/{id}/shipments` | Assign incoming units to a shipment | core |
| GET | `/shipments/{id}` | Read shipment | core |
| PATCH | `/shipments/{id}` | Update shipping details and progress | core |
| DELETE | `/shipments/{id}` | Remove unsent shipment and release assignments | core |
| POST | `/preorders/{id}/receive` | Receive selected units with or without shipping details | core |
| GET | `/inventory` | List inventory | core |
| GET | `/inventory/{id}` | Read inventory unit | core |
| PATCH | `/inventory/{id}` | Update condition and notes | core |
| POST | `/inventory/{id}/transfer` | Record non-sale transfer out of collection | enhanced |
| GET | `/sales` | List sales | core |
| POST | `/sales` | Sell selected owned units atomically | core |
| GET | `/sales/{id}` | Read sale and profit | core |
| POST | `/sales/{id}/void` | Void sale and restore stock | core |
| POST | `/sales/{id}/corrections` | Void and replace a sale atomically | core |
| GET | `/wishlist` | List wishlist | enhanced |
| POST | `/wishlist` | Create wishlist item | enhanced |
| GET | `/wishlist/{id}` | Read wishlist item | enhanced |
| PATCH | `/wishlist/{id}` | Update wishlist item | enhanced |
| POST | `/wishlist/{id}/archive` | Archive wishlist item | enhanced |
| POST | `/wishlist/{id}/restore` | Restore wishlist item | enhanced |
| POST | `/wishlist/{id}/convert` | Create preorder and mark wishlist converted | enhanced |
| POST | `/attachments` | Upload private image or payment proof | core |
| GET | `/attachments` | List attachments | core |
| GET | `/attachments/{id}/access` | Issue owner-only short-lived file URL | core |
| DELETE | `/attachments/{id}` | Soft-delete attachment | core |
| GET | `/overview` | Read three-metric collection overview | core |
| GET | `/activity` | List activity | core |
| GET | `/notifications` | List notifications | enhanced |
| POST | `/notifications/{id}/read` | Mark notification read | enhanced |
| GET | `/search` | List search | core |
| GET | `/reports/spending` | Read spending report | enhanced |
| GET | `/reports/inventory` | Read inventory report | enhanced |
| GET | `/reports/outstanding` | Read outstanding report | enhanced |
| GET | `/reports/sales` | Read sales report | enhanced |
| GET | `/reports/aging` | Read aging report | enhanced |
| GET | `/reports/preorder-status` | Read preorder-status report | enhanced |
| GET | `/exports/{entity}` | Download owner-scoped CSV | enhanced |
