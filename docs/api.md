# API

The running server documents itself at `/api/docs` (OpenAPI).

Authenticate with `Authorization: Bearer <token>`. Create tokens under **Settings**.

```sh
curl -X POST "$BOOKS_URL/api/scan" \
  -H "authorization: Bearer $BOOKS_TOKEN" -H 'content-type: application/json' \
  -d '{"code":"9780306406157","mode":"add","location":"Shelf A"}'
```

Errors are `{"message": "..."}` with a fitting status: `400` invalid input, `401` not signed in,
`403` role too low, `404` unknown, `409` conflicts with the current state, `503` lookup services down.

`GET /api/events` is a server-sent event stream that emits `changed` after every write.
