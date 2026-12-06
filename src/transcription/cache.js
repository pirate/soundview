// Stage large weights on disk rather than buffering a second copy in memory.
// OPFS publishes the new bytes on close, so an interrupted download isn't a cache hit.
export async function localModelAsset(directory, url, bytes, onDownload) {
  if (!directory) {
    onDownload();
    return url;
  }
  const name = new URL(url).pathname.split('/').at(-1);
  let handle, file;
  try {
    handle = await directory.getFileHandle(name, { create: true });
    file = await handle.getFile();
    if (file.size === bytes) return URL.createObjectURL(file);
  } catch {
    onDownload();
    return url;
  }
  onDownload();
  const response = await fetch(url, { cache: 'force-cache' });
  if (!response.ok || !response.body) throw new Error(`Model download failed (${response.status}): ${name}`);
  try {
    await response.body.pipeTo(await handle.createWritable());
    file = await handle.getFile();
  } catch {
    return url;
  }
  if (file.size !== bytes) {
    await directory.removeEntry(name).catch(() => {});
    throw new Error(`Incomplete model file: ${name}`);
  }
  return URL.createObjectURL(file);
}

export async function modelDirectory(revision) {
  try {
    const root = await navigator.storage.getDirectory();
    const models = await root.getDirectoryHandle('soundview-models', { create: true });
    return await models.getDirectoryHandle(revision, { create: true });
  } catch {
    return null;
  }
}
