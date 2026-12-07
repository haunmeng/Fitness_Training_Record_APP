package com.gemn.fitness.bluexlink;

import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.Log;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.vivo.health.deviceRpcSdk.Constant;
import com.vivo.health.deviceRpcSdk.DeviceRpcManager;
import com.vivo.health.deviceRpcSdk.DeviceRpcManager.InitCallBack;
import com.vivo.health.deviceRpcSdk.RpcLogger;
import com.vivo.health.deviceRpcSdk.client.Callback;
import com.vivo.health.deviceRpcSdk.client.RpcClient;
import com.vivo.health.deviceRpcSdk.data.Notification;
import com.vivo.health.deviceRpcSdk.data.Request;
import com.vivo.health.deviceRpcSdk.data.Response;
import com.vivo.health.deviceRpcSdk.service.IDataReceiver;
import com.vivo.health.deviceRpcSdk.util.Util;

import org.json.JSONException;
import org.json.JSONObject;
import org.json.JSONTokener;

import java.util.concurrent.atomic.AtomicBoolean;

/** Capacitor bridge for vivo's device-rpc SDK (compiled when libs/device-rpc.aar is present). */
@CapacitorPlugin(name = "BlueXlink")
public class BlueXlinkPlugin extends Plugin {

    public static final boolean IS_SDK_INCLUDED = true;

    private static final String TAG = "BlueXlinkPlugin";
    private static final String DEFAULT_HEALTH_PACKAGE = "com.vivo.health";
    private static final String ENCRY_STR = "9d540aa1662c449bac28118e4df7be9f";
    private static final long STATUS_POLL_MS = 2000L;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private DeviceRpcManager rpcManager;
    private String watchPackage = "com.gemn.fitness.watch";
    private boolean initialized;
    private boolean connected;
    private boolean receiverRegistered;
    private String lastInitMessage = "";
    private int lastDeviceInfoCode = -999;
    private String lastDeviceInfoData = "";
    private int lastSendCode = -999;
    private String lastSendData = "";
    private int rxCount = 0;
    private String lastRxType = "";

    private final Runnable statusPoller = new Runnable() {
        @Override
        public void run() {
            updateConnectionStatus();
            if (receiverRegistered) {
                mainHandler.postDelayed(this, STATUS_POLL_MS);
            }
        }
    };

    private final IDataReceiver dataReceiver = new IDataReceiver() {
        @Override
        public void onReceiveRequest(Request request) {
            if (request == null) {
                return;
            }
            Log.i(TAG, "onReceiveRequest action=" + request.getAction() + ", origin=" + request.getOriginPkgName());
            handleIncomingData(request.getData());
            if (rpcManager != null) {
                String replyPkg = request.getOriginPkgName();
                if (replyPkg == null || replyPkg.isEmpty()) {
                    replyPkg = getHealthPackage();
                }
                rpcManager.onResponse(new Response.Builder()
                        .build(request.getAction())
                        .code(0)
                        .pkgName(replyPkg)
                        .originPkgName(rpcManager.getOriginPkgName())
                        .seqId(request.getSeqId())
                        .modelVersion(request.getModelVersion())
                        .data("{\"code\":0}")
                        .build());
            }
        }

        @Override
        public void onReceiveNotification(Notification notification) {
            if (notification == null) {
                return;
            }
            Log.i(TAG, "onReceiveNotification action=" + notification.getAction() + ", origin=" + notification.getOriginPkgName());
            handleIncomingData(notification.getData());
        }
    };

    @Override
    public void load() {
        Log.i(TAG, "BlueXlinkPlugin loaded");
        try {
            RpcLogger.setLevel(1);
        } catch (Exception e) {
            Log.w(TAG, "Failed to configure RpcLogger level", e);
        }
    }

    @PluginMethod
    public void init(PluginCall call) {
        watchPackage = call.getString("package", "com.gemn.fitness.watch");
        String rawEncry = call.getString("encryStr");
        String encryStr = (rawEncry == null || rawEncry.trim().isEmpty()) ? ENCRY_STR : rawEncry.trim();

        Context appContext = getContext().getApplicationContext();
        DeviceRpcManager.HEALTH_PACKAGE_NAME = DEFAULT_HEALTH_PACKAGE;

        if (!isPackageInstalled(appContext, DEFAULT_HEALTH_PACKAGE)) {
            initialized = false;
            connected = false;
            lastInitMessage = "com.vivo.health not installed";
            JSObject fail = failure("未检测到 vivo 运动健康 (com.vivo.health)，无法连接手表");
            fail.put("diagnostics", buildDiagnostics(appContext));
            call.resolve(fail);
            return;
        }

        try {
            RpcLogger.setLevel(1);
            rpcManager = DeviceRpcManager.getInstance();

            if (initialized && rpcManager.getPermissionStatus()) {
                registerReceiver();
                updateConnectionStatus();
                JSObject result = new JSObject();
                result.put("success", true);
                result.put("message", lastInitMessage.isEmpty() ? "SDK initialized" : lastInitMessage);
                result.put("diagnostics", buildDiagnostics(appContext));
                call.resolve(result);
                return;
            }

            final AtomicBoolean resolved = new AtomicBoolean(false);
            // Must use the 3-arg init(Context, encryStr, cb): the 4-arg overload's 2nd arg overwrites HEALTH_PACKAGE_NAME!
            rpcManager.init(appContext, encryStr, new InitCallBack() {
                @Override
                public void initResult(boolean success, String message) {
                    if (!resolved.compareAndSet(false, true)) {
                        return;
                    }
                    boolean permissionPass = rpcManager != null && rpcManager.getPermissionStatus();
                    initialized = success && permissionPass;
                    lastInitMessage = message == null ? "" : message;
                    Log.i(TAG, "DeviceRpcManager initResult success=" + success + ", perm=" + permissionPass + ", msg=" + lastInitMessage);

                    mainHandler.post(() -> {
                        if (initialized) {
                            registerReceiver();
                            updateConnectionStatus();
                            JSObject result = new JSObject();
                            result.put("success", true);
                            result.put("message", lastInitMessage.isEmpty() ? "SDK initialized" : lastInitMessage);
                            result.put("diagnostics", buildDiagnostics(appContext));
                            call.resolve(result);
                        } else {
                            connected = false;
                            JSObject diagnostics = buildDiagnostics(appContext);
                            String reason = formatInitFailure(appContext, lastInitMessage, diagnostics);
                            JSObject fail = failure(reason);
                            fail.put("diagnostics", diagnostics);
                            call.resolve(fail);
                        }
                    });
                }
            });
        } catch (Exception e) {
            Log.e(TAG, "SDK init exception", e);
            JSObject fail = failure("Init exception: " + e.getMessage());
            fail.put("diagnostics", buildDiagnostics(appContext));
            call.resolve(fail);
        }
    }

    @PluginMethod
    public void connect(PluginCall call) {
        Context appContext = getContext().getApplicationContext();
        if (!initialized || rpcManager == null || !rpcManager.getPermissionStatus()) {
            JSObject fail = failure("SDK not initialized - call init() first");
            fail.put("diagnostics", buildDiagnostics(appContext));
            call.resolve(fail);
            return;
        }

        registerReceiver();
        notifyStatus("connecting");
        probeDeviceInfo(appContext);
        updateConnectionStatus();
        mainHandler.removeCallbacks(statusPoller);
        mainHandler.postDelayed(statusPoller, STATUS_POLL_MS);

        JSObject result = new JSObject();
        result.put("success", true);
        result.put("status", connected ? "connected" : "connecting");
        result.put("diagnostics", buildDiagnostics(appContext));
        call.resolve(result);
    }

    @PluginMethod
    public void disconnect(PluginCall call) {
        mainHandler.removeCallbacks(statusPoller);
        setConnected(false, "disconnected");
        JSObject result = new JSObject();
        result.put("success", true);
        call.resolve(result);
    }

    private boolean ensureReadyToSend(PluginCall call, Context appContext) {
        if (!initialized || rpcManager == null || !rpcManager.getPermissionStatus()) {
            JSObject fail = failure("SDK 尚未完成鉴权初始化");
            fail.put("diagnostics", buildDiagnostics(appContext));
            call.resolve(fail);
            return false;
        }
        updateConnectionStatus();
        if (!connected) {
            JSObject fail = failure("未连接 vivo 运动健康通道 (Binder 未就绪)");
            fail.put("diagnostics", buildDiagnostics(appContext));
            call.resolve(fail);
            return false;
        }
        return true;
    }

    @PluginMethod
    public void send(PluginCall call) {
        Context appContext = getContext().getApplicationContext();
        if (!ensureReadyToSend(call, appContext)) {
            return;
        }

        try {
            String healthPkg = getHealthPackage();
            String payload = call.getData().toString();
            Notification notification = new Notification.Builder()
                    .action(Constant.Action.ACTION_DEVICE_BUSINESS_DATA)
                    .modelVersion(Constant.MODEL_VERSION)
                    .pkgName(healthPkg)
                    .data(payload)
                    .build();
            RpcClient.getInstance().notify(notification);
            Log.i(TAG, "Sent notification via " + healthPkg + " (watchPackage=" + watchPackage + "), bytes=" + payload.length());
            JSObject result = new JSObject();
            result.put("success", true);
            call.resolve(result);
        } catch (Exception e) {
            Log.e(TAG, "Send exception", e);
            call.resolve(failure("Send failed: " + e.getMessage()));
        }
    }

    @PluginMethod
    public void sendRequest(PluginCall call) {
        Context appContext = getContext().getApplicationContext();
        if (!ensureReadyToSend(call, appContext)) {
            return;
        }

        try {
            String healthPkg = getHealthPackage();
            String payload = call.getData().toString();
            Request req = new Request.Builder()
                    .action(Constant.Action.ACTION_DEVICE_BUSINESS_DATA)
                    .modelVersion(Constant.MODEL_VERSION)
                    .pkgName(healthPkg)
                    .data(payload)
                    .build();
            final AtomicBoolean resolved = new AtomicBoolean(false);
            RpcClient.getInstance().callAsync(req, new Callback() {
                @Override
                public void onResponse(Response response) {
                    if (!resolved.compareAndSet(false, true)) {
                        return;
                    }
                    int code = response != null ? response.getCode() : -1;
                    String respData = (response != null && response.getData() != null) ? response.getData() : "";
                    lastSendCode = code;
                    lastSendData = respData;
                    Log.i(TAG, "sendRequest response code=" + code + ", data=" + respData);
                    mainHandler.post(() -> {
                        JSObject diag = buildDiagnostics(appContext);
                        JSObject result = new JSObject();
                        result.put("success", code == 0);
                        result.put("code", code);
                        result.put("responseData", respData);
                        result.put("diagnostics", diag);
                        if (code != 0) {
                            result.put("error", "RPC Request 返回 code=" + code + (respData.isEmpty() ? "" : " (" + respData + ")"));
                        }
                        call.resolve(result);
                    });
                }
            });
        } catch (Exception e) {
            Log.e(TAG, "sendRequest exception", e);
            JSObject fail = failure("sendRequest failed: " + e.getMessage());
            fail.put("diagnostics", buildDiagnostics(appContext));
            call.resolve(fail);
        }
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        Context appContext = getContext().getApplicationContext();
        updateConnectionStatus();
        JSObject result = new JSObject();
        result.put("initialized", initialized);
        result.put("connected", connected);
        result.put("diagnostics", buildDiagnostics(appContext));
        call.resolve(result);
    }

    private String getHealthPackage() {
        String pkg = DeviceRpcManager.getHealthPackageName();
        return (pkg == null || pkg.isEmpty()) ? DEFAULT_HEALTH_PACKAGE : pkg;
    }

    private void registerReceiver() {
        if (rpcManager != null && !receiverRegistered) {
            rpcManager.registerDataReceiver(dataReceiver);
            receiverRegistered = true;
        }
    }

    private void probeDeviceInfo(Context appContext) {
        if (!initialized || rpcManager == null || !rpcManager.getPermissionStatus()) {
            return;
        }
        try {
            Request infoReq = new Request.Builder()
                    .action(Constant.Action.ACTION_DEVICE_INFO)
                    .modelVersion(Constant.MODEL_VERSION)
                    .pkgName(getHealthPackage())
                    .data("{\"type\":\"type_device_info\"}")
                    .build();
            RpcClient.getInstance().callAsync(infoReq, new Callback() {
                @Override
                public void onResponse(Response response) {
                    if (response != null) {
                        lastDeviceInfoCode = response.getCode();
                        lastDeviceInfoData = response.getData() == null ? "" : response.getData();
                        Log.i(TAG, "ACTION_DEVICE_INFO code=" + lastDeviceInfoCode + ", data=" + lastDeviceInfoData);
                    }
                    mainHandler.post(() -> {
                        updateConnectionStatus();
                        notifyStatus(connected ? "connected" : "disconnected");
                    });
                }
            });
        } catch (Exception e) {
            Log.w(TAG, "probeDeviceInfo exception", e);
        }
    }

    private void updateConnectionStatus() {
        boolean nextConnected = false;
        if (initialized && rpcManager != null && rpcManager.getPermissionStatus()) {
            try {
                nextConnected = RpcClient.getInstance().isConnected(getHealthPackage());
            } catch (Exception e) {
                Log.w(TAG, "Unable to query health RPC connection", e);
            }
        }
        if (nextConnected != connected) {
            setConnected(nextConnected, nextConnected ? "connected" : "disconnected");
        }
    }

    private void setConnected(boolean value, String status) {
        connected = value;
        notifyStatus(status);
    }

    private void notifyStatus(String status) {
        JSObject event = new JSObject();
        event.put("status", status);
        try {
            event.put("diagnostics", buildDiagnostics(getContext().getApplicationContext()));
        } catch (Exception ignored) {
            // context may not be attached during teardown
        }
        notifyListeners("connectionStatusChange", event);
    }

    private void handleIncomingData(String data) {
        if (data == null || data.isEmpty()) {
            return;
        }
        JSObject unwrapped = unwrapIncomingJson(data);
        if (unwrapped == null) {
            Log.w(TAG, "Unparsed incoming watch payload: " + data);
            return;
        }
        rxCount++;
        lastRxType = unwrapped.getString("type", "");
        JSObject event = new JSObject();
        event.put("data", unwrapped);
        notifyListeners("messageReceived", event);
    }

    private JSObject unwrapIncomingJson(String raw) {
        Object current = raw;
        for (int depth = 0; depth < 4 && current != null; depth++) {
            if (current instanceof String) {
                String s = ((String) current).trim();
                if (s.isEmpty()) {
                    return null;
                }
                try {
                    current = new JSONTokener(s).nextValue();
                } catch (JSONException e) {
                    return null;
                }
            } else if (current instanceof JSONObject) {
                JSONObject json = (JSONObject) current;
                if (json.has("type")) {
                    try {
                        return JSObject.fromJSONObject(json);
                    } catch (JSONException e) {
                        return null;
                    }
                }
                if (json.has("data")) {
                    current = json.opt("data");
                } else {
                    try {
                        return JSObject.fromJSONObject(json);
                    } catch (JSONException e) {
                        return null;
                    }
                }
            } else {
                return null;
            }
        }
        return null;
    }

    private boolean isPackageInstalled(Context context, String pkg) {
        try {
            context.getPackageManager().getPackageInfo(pkg, 0);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private int readManifestAppId(Context context) {
        try {
            ApplicationInfo appInfo = context.getPackageManager()
                    .getApplicationInfo(context.getPackageName(), PackageManager.GET_META_DATA);
            Bundle meta = appInfo != null ? appInfo.metaData : null;
            if (meta == null) {
                return -1;
            }
            if (meta.containsKey("vivo.health.rpc.appid")) {
                return meta.getInt("vivo.health.rpc.appid", -1);
            }
            return meta.getInt("appid", -1);
        } catch (Exception e) {
            return -1;
        }
    }

    private int readBoundWatchCount(Context context) {
        try {
            return Settings.Global.getInt(context.getContentResolver(), "com.vivo.health.watch.boundWatchDeviceCount", -1);
        } catch (Exception e) {
            return -1;
        }
    }

    private JSObject buildDiagnostics(Context context) {
        JSObject diag = new JSObject();
        String healthPkg = getHealthPackage();
        boolean healthInstalled = isPackageInstalled(context, healthPkg);
        int healthVer = -1;
        if (rpcManager != null && healthInstalled) {
            try {
                healthVer = rpcManager.getHealthDeviceVersion();
            } catch (Exception ignored) {
                healthVer = -1;
            }
        }
        boolean permPass = rpcManager != null && rpcManager.getPermissionStatus();
        boolean binderConn = false;
        if (rpcManager != null) {
            try {
                binderConn = RpcClient.getInstance().isConnected(healthPkg);
            } catch (Exception ignored) {
                binderConn = false;
            }
        }
        diag.put("brand", Build.BRAND);
        diag.put("isVivoPhone", Util.isVivoPhone());
        diag.put("originPackage", context.getPackageName());
        diag.put("watchPackage", watchPackage);
        diag.put("healthPackage", healthPkg);
        diag.put("healthInstalled", healthInstalled);
        diag.put("healthDeviceVersion", healthVer);
        diag.put("manifestAppId", readManifestAppId(context));
        diag.put("boundWatchCount", readBoundWatchCount(context));
        diag.put("permissionPass", permPass);
        diag.put("binderConnected", binderConn);
        diag.put("initMessage", lastInitMessage);
        diag.put("deviceInfoCode", lastDeviceInfoCode);
        diag.put("deviceInfoData", lastDeviceInfoData);
        diag.put("lastSendCode", lastSendCode);
        diag.put("lastSendData", lastSendData);
        diag.put("rxCount", rxCount);
        diag.put("lastRxType", lastRxType);
        return diag;
    }

    private String formatInitFailure(Context context, String message, JSObject diag) {
        int bound = diag.optInt("boundWatchCount", -1);
        int healthVer = diag.optInt("healthDeviceVersion", -1);
        boolean isVivo = diag.optBoolean("isVivoPhone", false);
        if (isVivo && bound == 0) {
            return "vivo 运动健康未检测到已配对的手表 (boundWatchCount=0)，请先在 vivo 运动健康中连接手表";
        }
        if (message != null && !message.trim().isEmpty()) {
            return "SDK 鉴权失败: " + message + " (healthVer=" + healthVer + ", boundWatch=" + bound + ")";
        }
        return "SDK 鉴权未通过 (healthVer=" + healthVer + ", boundWatch=" + bound + ", origin=" + context.getPackageName() + "，请确认包名/签名与 vivo 开放平台 AppID 一致且 vivo 运动健康在后台运行)";
    }

    private JSObject failure(String error) {
        JSObject result = new JSObject();
        result.put("success", false);
        result.put("error", error);
        return result;
    }
}
