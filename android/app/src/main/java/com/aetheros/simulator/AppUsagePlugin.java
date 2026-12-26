package com.aetheros.simulator;

import android.app.AppOpsManager;
import android.app.usage.UsageStats;
import android.app.usage.UsageStatsManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.provider.Settings;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.ArrayList;
import java.util.Calendar;
import java.util.Comparator;
import java.util.List;

/**
 * AppUsagePlugin —— 角色感知用户真实打开了什么 App（如小红书/抖音）。
 *
 * 实现：UsageStatsManager 查询「使用情况访问」权限下最近使用过的前台应用。
 * - 免 root；需要用户在系统设置里手动授予一次「使用情况访问」（PACKAGE_USAGE_STATS 特殊权限）。
 * - 只读使用统计，不监控实时窗口、不采集内容；查询到的记录仅用于角色近况注入。
 */
@CapacitorPlugin(name = "AppUsage")
public class AppUsagePlugin extends Plugin {

    private boolean hasUsageStatsPermission() {
        // 标准检测：AppOpsManager 查 android:get_usage_stats 是否授予。
        // 旧实现用「最近 1 秒 queryUsageStats 非空」猜测，刚授权回来恰好有记录才 true，
        // 下次打开 App 那 1 秒没切 App 就误判没权限——表现为「权限无法保存、一直报错」。
        try {
            AppOpsManager appOps = (AppOpsManager) getContext().getSystemService(Context.APP_OPS_SERVICE);
            if (appOps == null) return false;
            int mode = appOps.checkOpNoThrow(
                AppOpsManager.OPSTR_GET_USAGE_STATS,
                android.os.Process.myUid(),
                getContext().getPackageName());
            return mode == AppOpsManager.MODE_ALLOWED;
        } catch (Throwable t) {
            return false;
        }
    }

    /** 是否有「使用情况访问」权限。 */
    @PluginMethod
    public void checkPermission(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", hasUsageStatsPermission());
        call.resolve(ret);
    }

    /** 跳到系统「使用情况访问」设置页（引导用户授权）。 */
    @PluginMethod
    public void openSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("openSettings failed: " + e.getMessage(), e);
        }
    }

    /**
     * 查询最近 durationMs 毫秒内使用过的前台 App。
     * 返回按最后使用时间倒序的数组：[{ packageName, appName, lastUsed, totalTimeInForeground }]
     * 过滤：自己（SullyOS）、桌面启动器、无图标/不可启动的系统包。
     */
    @PluginMethod
    public void queryRecentApps(PluginCall call) {
        long durationMs = call.getLong("durationMs", 6L * 3600 * 1000); // 默认最近 6 小时
        try {
            if (!hasUsageStatsPermission()) {
                call.reject("PERMISSION_DENIED");
                return;
            }
            UsageStatsManager usm = (UsageStatsManager) getContext().getSystemService(Context.USAGE_STATS_SERVICE);
            if (usm == null) {
                call.reject("UsageStatsManager unavailable");
                return;
            }
            long end = System.currentTimeMillis();
            long begin = end - Math.max(60_000, Math.min(durationMs, 24L * 3600 * 1000));
            List<UsageStats> stats = usm.queryUsageStats(UsageStatsManager.INTERVAL_DAILY, begin, end);
            if (stats == null) stats = new ArrayList<>();

            String selfPkg = getContext().getPackageName();
            List<UsageStats> usable = new ArrayList<>();
            for (UsageStats s : stats) {
                if (s == null || s.getLastTimeUsed() <= 0) continue;
                String pkg = s.getPackageName();
                if (pkg == null || pkg.equals(selfPkg)) continue;
                if (!isLaunchable(pkg)) continue;   // 只保留桌面能点开的应用（去掉系统壳）
                usable.add(s);
            }
            usable.sort(Comparator.comparingLong(UsageStats::getLastTimeUsed).reversed());

            PackageManager pm = getContext().getPackageManager();
            JSArray out = new JSArray();
            int max = Math.min(12, usable.size());
            for (int i = 0; i < max; i++) {
                UsageStats s = usable.get(i);
                JSObject item = new JSObject();
                item.put("packageName", s.getPackageName());
                item.put("appName", resolveAppName(pm, s.getPackageName()));
                item.put("lastUsed", s.getLastTimeUsed());
                item.put("totalTimeInForeground", s.getTotalTimeInForeground());
                out.put(item);
            }
            JSObject ret = new JSObject();
            ret.put("apps", out);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("queryRecentApps failed: " + e.getMessage(), e);
        }
    }

    /** 应用显示名（取不到就用包名）。 */
    private String resolveAppName(PackageManager pm, String pkg) {
        try {
            ApplicationInfo info = pm.getApplicationInfo(pkg, 0);
            CharSequence label = info.loadLabel(pm);
            return label != null ? label.toString() : pkg;
        } catch (Exception e) {
            return pkg;
        }
    }

    /** 判断该包是否是可从桌面启动的普通应用（排除系统设置/启动器/无图标包）。 */
    private boolean isLaunchable(String pkg) {
        try {
            Intent intent = new Intent(Intent.ACTION_MAIN);
            intent.addCategory(Intent.CATEGORY_LAUNCHER);
            intent.setPackage(pkg);
            List<ResolveInfo> list = getContext().getPackageManager().queryIntentActivities(intent, 0);
            return list != null && !list.isEmpty();
        } catch (Exception e) {
            return false;
        }
    }
}
