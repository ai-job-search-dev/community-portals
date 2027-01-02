# FreshRemoteRoles REST

All paths use https://freshremoteroles.com. See the [schema](https://freshremoteroles.com/developers/api/openapi.json).

| Path | Parameters | Result |
|---|---|---|
| /robots.txt | None | Reviewed rules must match before use. |
| /api/v1/jobs | Optional country code | Up to 100 cards in jobs, with snapshot and relative next. |
| /api/v1/jobs/{id} | include=description | One card plus plain text and relative next_description. |

Keep continuation URLs intact. A null link ends the sequence. Join description chunks without separators. An HTTP 409 invalidates the traversal. Closed or unknown IDs may return HTTP 404. Date maps to published_at, the listing's first appearance on this board. A country restriction can apply to any remote role.
