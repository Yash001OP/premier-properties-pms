import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/server/auth/session";
import { assertDirector } from "@/server/authorization/policy";
import { fail } from "@/server/http/response";

async function proxyBoard(request: NextRequest, path: string[]) {
  try {
    const ctx = await requireAuth(request);
    assertDirector(ctx);
  } catch (error) {
    return fail(error, crypto.randomUUID());
  }

  const port = process.env.BULL_BOARD_PORT ?? "3001";
  const suffix = path.length ? `/${path.join("/")}` : "";
  const target = `http://127.0.0.1:${port}/api/v1/admin/queues/board${suffix}${request.nextUrl.search}`;
  const secret = process.env.BULL_BOARD_SECRET || process.env.AUTH_SECRET || "";
  const upstream = await fetch(target, {
    method: request.method,
    headers: {
      "x-bull-board-secret": secret,
      accept: request.headers.get("accept") ?? "*/*",
    },
  });
  const body = await upstream.arrayBuffer();
  const headers = new Headers();
  const contentType = upstream.headers.get("content-type");
  if (contentType) headers.set("content-type", contentType);
  return new NextResponse(body, { status: upstream.status, headers });
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path?: string[] }> }
) {
  const { path } = await context.params;
  return proxyBoard(request, path ?? []);
}
