package com.aetheros.simulator;

import android.app.DownloadManager;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Environment;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;

@CapacitorPlugin(name = "ApkInstaller")
public class ApkInstallerPlugin extends Plugin {

 @PluginMethod
 public void downloadApk(PluginCall call) {
 String url = call.getString("url");
 String fileName = call.getString("fileName");

 if (url == null || url.trim().isEmpty()) {
 call.reject("Missing apk url");
 return;
 }

 if (fileName == null || fileName.trim().isEmpty()) {
 fileName = "sullyos-update.apk";
 }

 try {
 DownloadManager downloadManager =
 (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);

 if (downloadManager == null) {
 call.reject("DownloadManager not available");
 return;
 }

 DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url));
 request.setTitle("SullyOS 更新包");
 request.setDescription("正在下载更新...");
 request.setNotificationVisibility(
 DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED
 );
 request.setMimeType("application/vnd.android.package-archive");
 request.setDestinationInExternalFilesDir(
 getContext(),
 Environment.DIRECTORY_DOWNLOADS,
 fileName
 );

 long downloadId = downloadManager.enqueue(request);

 DownloadManager.Query query = new DownloadManager.Query();
 query.setFilterById(downloadId);

 boolean downloading = true;
 String localPath = null;

 while (downloading) {
 Cursor cursor = downloadManager.query(query);
 if (cursor == null) {
 break;
 }

 if (cursor.moveToFirst()) {
 int statusIndex = cursor.getColumnIndex(DownloadManager.COLUMN_STATUS);
 int localUriIndex = cursor.getColumnIndex(DownloadManager.COLUMN_LOCAL_URI);
 int reasonIndex = cursor.getColumnIndex(DownloadManager.COLUMN_REASON);

 int status = cursor.getInt(statusIndex);

 if (status == DownloadManager.STATUS_SUCCESSFUL) {
 String localUri = localUriIndex >= 0 ? cursor.getString(localUriIndex) : null;
 if (localUri != null && localUri.startsWith("file://")) {
 localPath = localUri.replace("file://", "");
 } else {
 localPath = localUri;
 }
 downloading = false;
 } else if (status == DownloadManager.STATUS_FAILED) {
 int reason = reasonIndex >= 0 ? cursor.getInt(reasonIndex) : -1;
 cursor.close();
 call.reject("Download failed, reason=" + reason);
 return;
 }
 }

 cursor.close();

 if (downloading) {
 try {
 Thread.sleep(500);
 } catch (InterruptedException ignored) {
 }
 }
 }

 if (localPath == null || localPath.trim().isEmpty()) {
 call.reject("Download finished but local path is empty");
 return;
 }

 JSObject ret = new JSObject();
 ret.put("ok", true);
 ret.put("path", localPath);
 call.resolve(ret);
 } catch (Exception e) {
 call.reject("Failed to download apk: " + e.getMessage(), e);
 }
 }

 @PluginMethod
 public void installApk(PluginCall call) {
 String path = call.getString("path");

 if (path == null || path.trim().isEmpty()) {
 call.reject("Missing apk path");
 return;
 }

 try {
 String normalizedPath = path;
 if (normalizedPath.startsWith("file://")) {
 normalizedPath = normalizedPath.replace("file://", "");
 }

 File apkFile = new File(normalizedPath);
 if (!apkFile.exists()) {
 call.reject("APK file does not exist: " + normalizedPath);
 return;
 }

 Uri apkUri = FileProvider.getUriForFile(
 getContext(),
 getContext().getPackageName() + ".fileprovider",
 apkFile
 );

 Intent intent = new Intent(Intent.ACTION_VIEW);
 intent.setDataAndType(apkUri, "application/vnd.android.package-archive");
 intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
 intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

 getContext().startActivity(intent);

 JSObject ret = new JSObject();
 ret.put("ok", true);
 call.resolve(ret);
 } catch (Exception e) {
 call.reject("Failed to open installer: " + e.getMessage(), e);
 }
 }
}