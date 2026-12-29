# Bottega Levante

Backend of the Bottega Levante online shop: coffee, kitchenware and table linen.
It takes the checkout sent by the website once the card or PayPal payment has gone
through, works out prices from the catalogue and stores the paid order.

Node 24 or later, no dependencies.

    npm start

Listens on http://127.0.0.1:3001.

| Variable        | Default     | Meaning                    |
| --------------- | ----------- | -------------------------- |
| `PORT`          | `3001`      | HTTP port                  |
| `DATABASE_PATH` | `orders.db` | SQLite file for the orders |

## Endpoints

- `POST /checkout` creates a paid order. Answers 201 with the order, 400 if the body is wrong.
- `GET /orders/:id` returns one order.
- `PATCH /orders/:id` changes its `status`, `paid` or `shipped`.
- `GET /health`

```json
{
  "customer": { "firstName": "Laura", "lastName": "Conti", "email": "laura.conti@example.com" },
  "deliveryAddress": {
    "firstName": "Laura", "lastName": "Conti",
    "street": "Via Garibaldi", "houseNumber": "8",
    "city": "Parma", "postalCode": "43121", "province": "PR", "country": "IT"
  },
  "deliveryMethod": "standard",
  "lines": [{ "sku": "CAF-ARA-250", "quantity": 2 }],
  "payment": { "method": "card", "transactionId": "txn_demo_1" }
}
```

Optional in the body: `customer.phone`, `billingAddress` (same as delivery when absent),
`discountCode`, `deliveryNote`, `giftMessage`, `payment.capturedAt` (now when absent).

## Code

- `src/types.ts` the order and everything in it
- `src/catalog.ts` products, delivery fees, discount codes
- `src/checkout.ts` checks the checkout body
- `src/orders.ts` builds, stores and reads orders
- `src/server.ts` HTTP
