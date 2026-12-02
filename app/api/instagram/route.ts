import type { NextRequest } from "next/server";
import { customerInstagramCallback, customerInstagramPost } from "@/lib/social-discovery/customer-instagram-oauth";
import instagramHandler from "../../../docs/igw-preview/api/instagram.mjs";

export const runtime = "nodejs";

type LegacyResponse = {
  setHeader(name: string, value: string): LegacyResponse;
  status(code: number): LegacyResponse;
  send(value: string): LegacyResponse;
  end(): LegacyResponse;
  redirect(code: number, destination: string): LegacyResponse;
};

export async function GET(request: NextRequest): Promise<Response> {
  const url = new URL(request.url);
  if (url.searchParams.get("state")?.startsWith("crm_")) return customerInstagramCallback(request);
  const headers = new Headers();
  let status = 200;
  let body: BodyInit | null = null;
  const response: LegacyResponse = {
    setHeader(name, value) {
      headers.set(name, value);
      return response;
    },
    status(code) {
      status = code;
      return response;
    },
    send(value) {
      body = value;
      return response;
    },
    end() {
      return response;
    },
    redirect(code, destination) {
      status = code;
      headers.set("Location", destination);
      return response;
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

export async function POST(request: NextRequest): Promise<Response> {
  return customerInstagramPost(request);
}
