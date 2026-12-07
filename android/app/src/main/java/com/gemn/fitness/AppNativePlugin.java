package com.gemn.fitness;

import android.Manifest;
import android.app.AlarmManager;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Build;
import android.view.Window;
import android.view.WindowManager;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/** Native helper plugin for dynamic status/navigation bars and background rest-timer notifications. */
@CapacitorPlugin(
        name = "AppNative",
        permissions = {
                @Permission(
                        strings = { Manifest.permission.POST_NOTIFICATIONS },
                        alias = "notifications"
                )
        }
)
public class AppNativePlugin extends Plugin {

    private static final String PREFS_NAME = "fitness_native_prefs";
    private static final String KEY_ASKED_NOTIF = "asked_notif_perm";
    private static final int ALARM_REQUEST_CODE = 2001;

    @SuppressWarnings("deprecation")
    @PluginMethod
    public void setSystemBars(PluginCall call) {
        String statusBarHex = call.getString("statusBarColor", "#0f0f0f");
        String navBarHex = call.getString("navBarColor", "#1a1a1a");
        boolean isLight = Boolean.TRUE.equals(call.getBoolean("isLight", false));

        getActivity().runOnUiThread(() -> {
            try {
                Window window = getActivity().getWindow();
                window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
                window.setStatusBarColor(Color.parseColor(statusBarHex));
                window.setNavigationBarColor(Color.parseColor(navBarHex));

                WindowInsetsControllerCompat controller =
                        WindowCompat.getInsetsController(window, window.getDecorView());
                if (controller != null) {
                    controller.setAppearanceLightStatusBars(isLight);
                    controller.setAppearanceLightNavigationBars(isLight);
                }
                call.resolve();
            } catch (Exception e) {
                call.resolve();
            }
        });
    }

    @PluginMethod
    public void scheduleRestNotification(PluginCall call) {
        int delaySeconds = call.getInt("delaySeconds", 0);
        if (delaySeconds < 2) {
            JSObject res = new JSObject();
            res.put("scheduled", false);
            call.resolve(res);
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && getPermissionState("notifications") != PermissionState.GRANTED) {
            SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            boolean alreadyAsked = prefs.getBoolean(KEY_ASKED_NOTIF, false);
            if (!alreadyAsked) {
                prefs.edit().putBoolean(KEY_ASKED_NOTIF, true).apply();
                requestPermissionForAlias("notifications", call, "notificationPermissionCallback");
                return;
            }
            JSObject res = new JSObject();
            res.put("scheduled", false);
            call.resolve(res);
            return;
        }

        doScheduleAlarm(call);
    }

    @PermissionCallback
    private void notificationPermissionCallback(PluginCall call) {
        if (getPermissionState("notifications") == PermissionState.GRANTED) {
            doScheduleAlarm(call);
        } else {
            JSObject res = new JSObject();
            res.put("scheduled", false);
            call.resolve(res);
        }
    }

    private void doScheduleAlarm(PluginCall call) {
        int delaySeconds = call.getInt("delaySeconds", 90);
        String title = call.getString("title", "组间休息结束");
        String body = call.getString("body", "休息时间到，准备开始下一组训练！");

        Context context = getContext();
        RestTimerReceiver.ensureChannel(context);

        AlarmManager alarmManager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarmManager == null) {
            JSObject res = new JSObject();
            res.put("scheduled", false);
            call.resolve(res);
            return;
        }

        PendingIntent pendingIntent = buildAlarmPendingIntent(context, title, body);
        alarmManager.cancel(pendingIntent);

        long triggerAtMillis = System.currentTimeMillis() + delaySeconds * 1000L;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            if (alarmManager.canScheduleExactAlarms()) {
                alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMillis, pendingIntent);
            } else {
                alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMillis, pendingIntent);
            }
        } else {
            alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMillis, pendingIntent);
        }

        JSObject res = new JSObject();
        res.put("scheduled", true);
        call.resolve(res);
    }

    @PluginMethod
    public void cancelRestNotification(PluginCall call) {
        Context context = getContext();
        AlarmManager alarmManager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (alarmManager != null) {
            PendingIntent pendingIntent = buildAlarmPendingIntent(context, "", "");
            alarmManager.cancel(pendingIntent);
        }
        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.cancel(RestTimerReceiver.NOTIFICATION_ID);
        }
        call.resolve();
    }

    private PendingIntent buildAlarmPendingIntent(Context context, String title, String body) {
        Intent intent = new Intent(context, RestTimerReceiver.class);
        intent.putExtra(RestTimerReceiver.EXTRA_TITLE, title);
        intent.putExtra(RestTimerReceiver.EXTRA_BODY, body);
        return PendingIntent.getBroadcast(
                context,
                ALARM_REQUEST_CODE,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }
}
