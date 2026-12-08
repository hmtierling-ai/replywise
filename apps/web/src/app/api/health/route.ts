import { connection, NextResponse } from "next/server";

// Railway healthcheck (spec M7b §1.1): proves the server answers. It deliberately touches no
// database or Redis, so a slow dependency never fails a deploy.
export async function GET() {
  await connection();
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
