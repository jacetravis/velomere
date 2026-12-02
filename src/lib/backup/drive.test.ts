import assert from "node:assert/strict";
import test from "node:test";
import { classifyBackupName, listAppBackupFolders, uploadDriveBytes } from "./drive.ts";
import { writeBackupFile, type BackupFolder } from "./folder.ts";

test("a Drive upload is recorded only when the API returns a file id", async () => {
  const body = new Uint8Array([1, 2, 3, 4]);
  const uploaded = await uploadDriveBytes({
    token: "token",
    folderId: "folder",
    name: "solace-journal.zip",
    bytes: body,
    fetchImpl: async () => new Response(JSON.stringify({ id: "file-1", name: "solace-journal.zip" }), { status: 200 }),
  });
  assert.equal(uploaded.id, "file-1");
  await assert.rejects(
    () =>
      uploadDriveBytes({
        token: "token",
        folderId: "folder",
        name: "solace-journal.zip",
        bytes: body,
        fetchImpl: async () => new Response(JSON.stringify({}), { status: 200 }),
      }),
    /did not confirm/,
  );
});

test("an expired Drive token is not reported as a successful upload", async () => {
  await assert.rejects(
    () =>
      uploadDriveBytes({
        token: "expired",
        folderId: "folder",
        name: "solace-journal.zip",
        bytes: new Uint8Array([1]),
        fetchImpl: async () => new Response("unauthorized", { status: 401 }),
      }),
    /authorization expired/,
  );
});

test("a selected folder write finishes only when the saved file matches", async () => {
  let written = 0;
  const folder: BackupFolder = {
    name: "Backups",
    getFileHandle: async () => ({
      createWritable: async () => ({
        write: async (blob) => {
          written = blob.size;
        },
        close: async () => undefined,
      }),
      getFile: async () => ({ size: written }),
    }),
  };
  const bytes = new Uint8Array([9, 8, 7, 6]);
  await writeBackupFile(folder, "solace-journal-test.zip", bytes);
  assert.equal(written, bytes.byteLength);
});

test("app backup folders are listed without picking a file, and names are classified", async () => {
  assert.equal(classifyBackupName("threshold-settings.zip"), "settings");
  assert.equal(classifyBackupName("solace-journal-2026.zip"), "journal");
  assert.equal(classifyBackupName("velomere-library.zip"), "library");
  const folders = await listAppBackupFolders("token", async (url) => {
    assert.match(String(url), /mimeType/);
    assert.match(String(url), /Threshold%20of%20Solace%20backups/);
    return new Response(JSON.stringify({ files: [{ id: "folder-1", name: "Threshold of Solace backups" }] }), { status: 200 });
  });
  assert.equal(folders[0]?.id, "folder-1");
});
