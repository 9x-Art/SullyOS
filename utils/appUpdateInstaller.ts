import { Filesystem, Directory } from '@capacitor/filesystem';
import { FileTransfer } from '@capacitor/file-transfer';
import type { UpdateManifest } from './appUpdateChecker';

export async function downloadUpdateApk(
 manifest: UpdateManifest,
 onProgress?: (percent: number) => void,
): Promise<string> {
 const fileName = `sullyos-update-${manifest.version}.apk`;

 const targetUri = (
 await Filesystem.getUri({
 directory: Directory.Cache,
 path: fileName,
 })
 ).uri;

 const progressListener = await FileTransfer.addListener('progress', progress => {
 if (!onProgress || !progress.contentLength) return;
 const percent = Math.min(
 100,
 Math.round((progress.bytes / progress.contentLength) * 100),
 );
 onProgress(percent);
 });

 try {
 await FileTransfer.downloadFile({
 url: manifest.apkUrl,
 path: targetUri,
 progress: true,
 });
 return targetUri;
 } finally {
 await progressListener.remove();
 }
}