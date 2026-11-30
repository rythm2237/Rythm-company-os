import instagramHandler from "../../../docs/igw-preview/api/instagram.mjs";

export const runtime = "nodejs";

export async function GET(request) {
  const url = new URL(request.url);
  const headers = new Headers();
  let status = 200;
  let body = null;
  const response = {
    setHeader(name, value) {
      headers.set(name, String(value));
      return this;
    },
    status(code) {
      status = code;
      return this;
    },
    send(value) {
      body = String(value);
      return this;
    },
    end() {
      return this;
    },
    redirect(code, destination) {
      status = code;
      headers.set("Location", destination);
      return this;
    },
  };

  await instagramHandler(
    {
      method: "GET",
      url: `${url.pathname}${url.search}`,
      headers: { cookie: request.headers.get("cookie") ?? "" },
    },
    response,
  );

  return new Response(body, { status, headers });
}
