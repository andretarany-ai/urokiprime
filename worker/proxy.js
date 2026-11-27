// Необязательный прокси для Cloudflare Workers.
// Нужен, если хотите дать сайт друзьям, не раздавая свой API-ключ.
//
// Секреты воркера (Settings → Variables → Secrets):
//   ANTHROPIC_API_KEY — ваш ключ sk-ant-...
//   SITE_PASSWORD     — пароль, который люди вводят на сайте вместо ключа
// Переменная (необязательно):
//   ALLOWED_ORIGIN    — адрес сайта, например https://andretarany-ai.github.io

export default {
  async fetch(request, env) {
    const origin = env.ALLOWED_ORIGIN || "*";
    const cors = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "*",
      "Access-Control-Max-Age": "86400",
    };
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });

    const url = new URL(request.url);
    if (request.method !== "POST" || url.pathname !== "/v1/messages") {
      return new Response("Not found", { status: 404, headers: cors });
    }
    if (!env.SITE_PASSWORD || request.headers.get("x-api-key") !== env.SITE_PASSWORD) {
      return new Response(
        JSON.stringify({ type: "error", error: { type: "authentication_error", message: "Неверный пароль" } }),
        { status: 401, headers: { ...cors, "content-type": "application/json" } }
      );
    }

    const headers = new Headers();
    for (const h of ["content-type", "anthropic-version", "anthropic-beta"]) {
      const v = request.headers.get(h);
      if (v) headers.set(h, v);
    }
    headers.set("x-api-key", env.ANTHROPIC_API_KEY);

    const upstream = await fetch("https://api.anthropic.com/v1/messages" + url.search, {
      method: "POST",
      headers,
      body: request.body,
    });
    const out = new Headers(upstream.headers);
    for (const [k, v] of Object.entries(cors)) out.set(k, v);
    return new Response(upstream.body, { status: upstream.status, headers: out });
  },
};
