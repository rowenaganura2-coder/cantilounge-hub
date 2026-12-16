import { google } from "googleapis";
import { Readable } from "node:stream";
import { loadLocalServerEnv } from "./server-env.server";

const backupFolderName = "CantiLounge Backups";
const backupFilePattern = /^cantilounge-backup-\d{4}-\d{2}-\d{2}-\d{9}\.clbackup$/;
const maxBackupBytes = 50 * 1024 * 1024;

export type GoogleDriveBackup = {
  id: string;
  name: string;
  createdTime: string | null;
  size: string | null;
};

function getDriveClient() {
  loadLocalServerEnv();
  const clientId = process.env["GOOGLE_DRIVE_CLIENT_ID"];
  const clientSecret = process.env["GOOGLE_DRIVE_CLIENT_SECRET"];
  const refreshToken = process.env["GOOGLE_DRIVE_REFRESH_TOKEN"];
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error(
      "Google Drive backups are not configured. Set GOOGLE_DRIVE_CLIENT_ID, GOOGLE_DRIVE_CLIENT_SECRET, and GOOGLE_DRIVE_REFRESH_TOKEN.",
    );
  }

  const auth = new google.auth.OAuth2(clientId, clientSecret);
  auth.setCredentials({ refresh_token: refreshToken });
  return google.drive({ version: "v3", auth });
}

async function getBackupFolder(drive: ReturnType<typeof google.drive>) {
  const listed = await drive.files.list({
    q: `name = '${backupFolderName}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
    spaces: "drive",
    pageSize: 1,
    fields: "files(id,name)",
  });
  const existing = listed.data.files?.[0];
  if (existing?.id) return existing.id;

  const created = await drive.files.create({
    requestBody: {
      name: backupFolderName,
      mimeType: "application/vnd.google-apps.folder",
    },
    fields: "id",
  });
  if (!created.data.id) throw new Error("Google Drive did not return the backup folder ID.");
  return created.data.id;
}

function isEncryptedBackup(content: string) {
  if (Buffer.byteLength(content, "utf8") > maxBackupBytes) {
    throw new Error("The encrypted backup is too large to upload (maximum 50 MB).");
  }
  let value: unknown;
  try {
    value = JSON.parse(content);
  } catch {
    throw new Error("The backup file is not valid JSON.");
  }
  if (
    !value ||
    typeof value !== "object" ||
    !("format" in value) ||
    value.format !== "cantilounge-hub-encrypted-backup" ||
    !("version" in value) ||
    value.version !== 1
  ) {
    throw new Error("Only encrypted CantiLounge backup files can be uploaded.");
  }
}

export async function listGoogleDriveBackups(): Promise<GoogleDriveBackup[]> {
  const drive = getDriveClient();
  const folderId = await getBackupFolder(drive);
  const result = await drive.files.list({
    q: `'${folderId}' in parents and trashed = false`,
    spaces: "drive",
    orderBy: "createdTime desc",
    pageSize: 100,
    fields: "files(id,name,createdTime,size)",
  });
  return (result.data.files ?? [])
    .filter((file) => file.id && file.name && backupFilePattern.test(file.name))
    .map((file) => ({
      id: file.id!,
      name: file.name!,
      createdTime: file.createdTime ?? null,
      size: file.size ?? null,
    }));
}

export async function uploadGoogleDriveBackup(content: string) {
  isEncryptedBackup(content);
  const drive = getDriveClient();
  const folderId = await getBackupFolder(drive);
  const timestamp = new Date();
  const date = timestamp.toISOString().slice(0, 10);
  const time = timestamp.toISOString().slice(11, 23).replace(/[-:.]/g, "");
  const name = `cantilounge-backup-${date}-${time}.clbackup`;
  const result = await drive.files.create({
    requestBody: {
      name,
      mimeType: "application/json",
      parents: [folderId],
    },
    media: {
      mimeType: "application/json",
      body: Readable.from([content]),
    },
    fields: "id,name,createdTime,size",
  });
  if (!result.data.id || !result.data.name) {
    throw new Error("Google Drive did not confirm the uploaded backup.");
  }
  return {
    id: result.data.id,
    name: result.data.name,
    createdTime: result.data.createdTime ?? null,
    size: result.data.size ?? null,
  } satisfies GoogleDriveBackup;
}

export async function downloadGoogleDriveBackup(fileId: string) {
  if (!fileId || fileId.length > 200) throw new Error("Invalid Google Drive file ID.");
  const drive = getDriveClient();
  const folderId = await getBackupFolder(drive);
  const metadata = await drive.files.get({
    fileId,
    fields: "id,name,mimeType,parents,trashed,size",
  });
  const file = metadata.data;
  if (
    file.trashed ||
    !file.parents?.includes(folderId) ||
    !file.name ||
    !backupFilePattern.test(file.name) ||
    file.mimeType !== "application/json" ||
    (file.size && Number(file.size) > maxBackupBytes)
  ) {
    throw new Error("The selected file is not a valid CantiLounge backup in the app folder.");
  }
  const response = await drive.files.get({ fileId, alt: "media" }, { responseType: "stream" });
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of response.data as Readable) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += bytes.length;
    if (size > maxBackupBytes) {
      throw new Error("The selected backup is too large to restore (maximum 50 MB).");
    }
    chunks.push(bytes);
  }
  const content = Buffer.concat(chunks).toString("utf8");
  isEncryptedBackup(content);
  return content;
}
