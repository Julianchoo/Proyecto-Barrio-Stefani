import { asc, isNotNull } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  findOrCreateFolder,
  getAccessToken,
  getBackupFolderId,
  listFileNames,
  uploadBufferToDrive,
} from "@/lib/google-drive";
import { pagos } from "@/lib/schema";

// Copia a Drive (subcarpeta "comprobantes") los comprobantes de pago que todavia no estan.
// Incremental: el nombre en Drive es unico por archivo de Blob, asi que cada uno se sube una sola vez.
export async function backupComprobantes() {
  const rows = await db
    .select({
      id: pagos.id,
      contratoId: pagos.contratoId,
      url: pagos.comprobanteUrl,
      pathname: pagos.comprobantePathname,
    })
    .from(pagos)
    .where(isNotNull(pagos.comprobanteUrl))
    .orderBy(asc(pagos.id));

  const accessToken = await getAccessToken();
  const folderId = await findOrCreateFolder(accessToken, "comprobantes", getBackupFolderId());
  const existing = await listFileNames(accessToken, folderId);

  let uploaded = 0;
  const errors: { pagoId: number; error: string }[] = [];

  for (const row of rows) {
    // En desarrollo local la URL es relativa (/uploads/...): no hay nada que respaldar.
    if (!row.url?.startsWith("http")) continue;
    const basename = (row.pathname ?? new URL(row.url).pathname).split("/").pop();
    const filename = `contrato-${row.contratoId}_pago-${row.id}_${basename}`;
    if (existing.has(filename)) continue;

    try {
      const response = await fetch(row.url);
      if (!response.ok) throw new Error(`Blob respondio ${response.status}`);
      await uploadBufferToDrive({
        buffer: Buffer.from(await response.arrayBuffer()),
        filename,
        mimeType: response.headers.get("content-type") ?? "application/octet-stream",
        parentId: folderId,
        accessToken,
      });
      uploaded++;
    } catch (error) {
      errors.push({ pagoId: row.id, error: error instanceof Error ? error.message : String(error) });
    }
  }

  return { total: rows.length, uploaded, alreadyInDrive: existing.size, errors };
}
