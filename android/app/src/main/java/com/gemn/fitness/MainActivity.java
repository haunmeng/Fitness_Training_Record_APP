package com.gemn.fitness;

import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;
import com.gemn.fitness.bluexlink.BlueXlinkPlugin;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AppNativePlugin.class);
        if (BlueXlinkPlugin.IS_SDK_INCLUDED) {
            registerPlugin(BlueXlinkPlugin.class);
        }
        super.onCreate(savedInstanceState);

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView == null) {
                    finish();
                    return;
                }
                webView.evaluateJavascript(
                        "(typeof window.__handleAppBack === 'function') ? window.__handleAppBack() : 'exit'",
                        value -> {
                            if ("\"exit\"".equals(value) || "null".equals(value)) {
                                finish();
                            }
                        }
                );
            }
        });
    }
}
