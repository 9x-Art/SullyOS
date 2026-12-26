package com.aetheros.simulator;

import android.content.Intent;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * ShareTargetPlugin —— 系统分享面板入口。
 *
 * 微博/小红书/浏览器等 App 点「分享 → SullyOS」时，系统以 ACTION_SEND(text/plain)
 * 打开 MainActivity（冷启动走 onCreate，热启动走 onNewIntent）。MainActivity 把
 * EXTRA_TEXT 塞进本插件的静态暂存区；JS 侧在聊天页轮询 getSharedText()（读后即清），
 * 拿到后作为一条待发送文本走现有发送管线（自动吃到 weibo_card / xhs_card 解析）。
 */
@CapacitorPlugin(name = "ShareTarget")
public class ShareTargetPlugin extends Plugin {

    /** 暂存最近一次分享进来的文本（跨 onNewIntent 保留，JS 读一次即清）。 */
    private static volatile String pendingShare = null;

    /** MainActivity 转发 intent 进来，提取分享文本。 */
    static void handleIncomingIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        String type = intent.getType();
        if (Intent.ACTION_SEND.equals(action) && type != null && "text/plain".equals(type)) {
            String text = intent.getStringExtra(Intent.EXTRA_TEXT);
            if (text != null && !text.trim().isEmpty()) {
                pendingShare = text.trim();
            }
        }
    }

    /** JS 拉取暂存的分享文本；读后即清（只消费一次）。 */
    @PluginMethod
    public void getSharedText(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("text", pendingShare);
        pendingShare = null;
        call.resolve(ret);
    }
}
