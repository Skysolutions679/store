export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      let apiOrigin;
      try {
        apiOrigin = new URL(env.API_ORIGIN);
      } catch {
        return Response.json({ error: "API_ORIGIN must be configured." }, { status: 503 });
      }
      if (apiOrigin.protocol !== "https:" || apiOrigin.pathname !== "/") {
        return Response.json({ error: "API_ORIGIN must be an HTTPS origin." }, { status: 503 });
      }
      apiOrigin.pathname = url.pathname;
      apiOrigin.search = url.search;
      return fetch(new Request(apiOrigin, request));
    }
    if (!env.ASSETS || typeof env.ASSETS.fetch !== "function") {
      return new Response("The ASSETS binding is not configured.", { status: 503 });
    }
    return env.ASSETS.fetch(request);
  },
};
