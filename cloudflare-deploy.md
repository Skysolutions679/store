# Cloudflare deployment

1. Deploy the static files from the project root and configure the Worker asset
	binding as `ASSETS`.
2. Deploy the API separately on Railway, Render, Fly.io, or a VM.
3. Configure the Worker variable `API_ORIGIN` to the API's HTTPS origin only,
	such as `https://inventory-api.example.com` (do not append `/api`).
4. Configure the API's `JWT_SECRET` to a random value of at least 32 bytes and
	keep the JSON database on persistent storage. The Worker proxies `/api/*`
	to `API_ORIGIN` and sends other requests to `ASSETS`.
