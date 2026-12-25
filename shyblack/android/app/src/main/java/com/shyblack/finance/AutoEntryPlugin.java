package com.shyblack.finance;

import android.content.ComponentName;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.provider.Settings;

import androidx.core.app.NotificationManagerCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONException;

import java.util.HashSet;
import java.util.Set;

/** Bridge between the web app and {@link PaymentNotificationService}. */
@CapacitorPlugin(name = "AutoEntry")
public class AutoEntryPlugin extends Plugin {

    @Override
    public void load() {
        PaymentNotificationService.setListener(() -> notifyListeners("paymentCaptured", new JSObject()));
    }

    @Override
    protected void handleOnDestroy() {
        PaymentNotificationService.setListener(null);
    }

    private SharedPreferences prefs() {
        return PaymentNotificationService.prefs(getContext());
    }

    private JSObject status() {
        JSObject out = new JSObject();
        out.put("granted", NotificationManagerCompat.getEnabledListenerPackages(getContext())
            .contains(getContext().getPackageName()));
        out.put("enabled", prefs().getBoolean(PaymentNotificationService.KEY_ENABLED, false));
        out.put("includeSms", prefs().getBoolean(PaymentNotificationService.KEY_SMS, false));
        return out;
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        call.resolve(status());
    }

    @PluginMethod
    public void configure(PluginCall call) {
        SharedPreferences.Editor editor = prefs().edit();
        Boolean enabled = call.getBoolean("enabled");
        Boolean includeSms = call.getBoolean("includeSms");
        if (enabled != null) {
            editor.putBoolean(PaymentNotificationService.KEY_ENABLED, enabled);
            // Turning it off also forgets anything not yet added.
            if (!enabled) editor.remove(PaymentNotificationService.KEY_QUEUE);
        }
        if (includeSms != null) editor.putBoolean(PaymentNotificationService.KEY_SMS, includeSms);
        editor.commit();
        call.resolve(status());
    }

    @PluginMethod
    public void openAccessSettings(PluginCall call) {
        Intent list = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
        list.putExtra(":settings:fragment_args_key",
            new ComponentName(getContext(), PaymentNotificationService.class).flattenToString());
        open(call, list);
    }

    @PluginMethod
    public void openAppInfo(PluginCall call) {
        open(call, new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
            Uri.fromParts("package", getContext().getPackageName(), null)));
    }

    private void open(PluginCall call, Intent intent) {
        try {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not open settings");
        }
    }

    @PluginMethod
    public void getPending(PluginCall call) {
        JSObject out = new JSObject();
        try {
            out.put("items", new JSArray(PaymentNotificationService.readQueue(prefs()).toString()));
        } catch (JSONException e) {
            out.put("items", new JSArray());
        }
        call.resolve(out);
    }

    @PluginMethod
    public void acknowledge(PluginCall call) {
        Set<String> stamps = new HashSet<>();
        JSArray list = call.getArray("stamps");
        if (list != null) {
            for (int i = 0; i < list.length(); i++) stamps.add(list.optString(i));
        }
        PaymentNotificationService.acknowledge(prefs(), stamps);
        call.resolve();
    }
}
