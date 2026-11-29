# Ignored EPC prefixes

Shoppers carry tags from other stores. An EPC that starts with a prefix on this list is ignored by the gate: no beep,
no alarm record and no CCTV snapshot. Every route needs a JWT.

Sales do not read this list. A sale that contains a matching EPC is recorded as usual, and a prefix is never added to
the sold list.

**Keep prefixes as long as you can.** A matching tag is ignored even when it is unsold stock, so a prefix that also
fits your own tags switches theft protection off for them. `E280`, for example, starts many factory-default EPCs whatever
the store, and one hex digit can cover a whole store. Before adding one, check it against
`GET /api/v1/anti-theft/epcs?search=<prefix>`, which lists sold EPCs that contain it.

## Fields

| Field | Rule |
| --- | --- |
| `prefix` | Required. 1 to 128 hexadecimal characters after spaces are removed. Stored uppercase. Unique. |
| `note` | Optional. Up to 300 characters, for example `Uniqlo`. A blank note is stored as null. |

The server strips spaces and uppercases the prefix, the same way it does for every EPC. `e280 1170` and `E2801170` are
the same prefix.

## Routes

| Method | Path | Body |
| --- | --- | --- |
| GET | `/api/v1/anti-theft/ignored-prefixes?page=1&limit=10` | None. Sorted by prefix. `limit` is 1 to 50. |
| GET | `/api/v1/anti-theft/ignored-prefixes/:id` | None |
| POST | `/api/v1/anti-theft/ignored-prefixes` | JSON |
| PATCH | `/api/v1/anti-theft/ignored-prefixes/:id` | JSON. Send only the fields that change. A blank or null `note` clears it. |
| DELETE | `/api/v1/anti-theft/ignored-prefixes/:id` | None. Returns the deleted prefix. |

A field that is not listed above is rejected.

A change applies to the next gate read. No restart or redeploy is needed. When several server instances share one
database, the others follow within 10 seconds.

## Response

```json
{
  "statusCode": 201,
  "message": "Success",
  "data": {
    "id": "0d2c6f0e-5a0b-4c53-9a0e-3f6c1a7b8e21",
    "prefix": "E28011700000020A",
    "note": "Uniqlo",
    "createdAt": "2026-11-30T02:00:00.000Z",
    "updatedAt": "2026-11-30T02:00:00.000Z"
  }
}
```

The list puts the prefixes in `data.data` and `{ "total", "page", "limit", "lastPage" }` in `data.meta`.

## Errors

| Status | When |
| --- | --- |
| 400 | The prefix is empty or not hexadecimal, or another field breaks a rule above. `message` says which. |
| 401 | The JWT is missing or invalid. |
| 404 | No ignored prefix has that id. |
| 409 | That prefix is already on the list, in any case or spacing. |

## What the gate sees

| Route | For a matching EPC |
| --- | --- |
| [`POST /api/v1/anti-theft/known-epcs/check`](gate-sold-check-api.md) | `"ignored": true` in its result. `sold` is still reported. |
| [`POST /api/v1/alarms`](gate-alarm-api.md) | HTTP 200 with `"outcome": "ignored_prefix"`. |

## curl

Bash:

```bash
curl -X POST http://localhost:8000/api/v1/anti-theft/ignored-prefixes \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"prefix":"E28011700000020A","note":"Uniqlo"}'

curl "http://localhost:8000/api/v1/anti-theft/ignored-prefixes?page=1&limit=50" \
  -H "Authorization: Bearer $TOKEN"
```
