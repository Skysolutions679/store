export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      return fetch(
        `https://localhost:4000${url.pathname}${url.search}`,
        request,
      );
    }
    return fetch(new Request(new URL("/index.html", url), request));
  },
};
