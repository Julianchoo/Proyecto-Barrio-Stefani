import { NextResponse } from "next/server";
import { backupComprobantes } from "@/lib/comprobantes-backup";
import { createCrmBackup } from "@/lib/crm-backup";
import { uploadBufferToDrive } from "@/lib/google-drive";

export const runtime = "nodejs";
// La primera corrida sube todos los comprobantes existentes; las siguientes, solo los nuevos.
export const maxDuration = 300;

function isAuthorized(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  return cronSecret && request.headers.get("Authorization") === `Bearer ${cronSecret}`;
}

export async function GET(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const backup = await createCrmBackup();
  const file = await uploadBufferToDrive({
    buffer: backup.buffer,
    filename: backup.filename,
    mimeType: "application/gzip",
  });

  // Despues del backup de la base: si falla o se corta, la base ya quedo respaldada
  // y la proxima corrida retoma los comprobantes que falten.
  const comprobantes = await backupComprobantes().catch((error: unknown) => ({
    error: error instanceof Error ? error.message : String(error),
  }));

  return NextResponse.json({
    ok: true,
    uploadedAt: new Date().toISOString(),
    file,
    backup: {
      filename: backup.filename,
      byteLength: backup.buffer.length,
      manifest: backup.manifest,
    },
    comprobantes,
  });
}
