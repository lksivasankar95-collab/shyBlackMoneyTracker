package com.shyblack.finance;

import android.app.Notification;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Reads payment alerts so the app can add the entry by itself.
 *
 * Privacy rules, enforced here before anything is stored:
 *  - does nothing until the user turns the feature on inside the app
 *  - looks only at the payment apps listed below, and at bank SMS only when the
 *    user also turned that on
 *  - an SMS counts only when the sender is a bank/service header, never a person
 *  - keeps a message only if it has an amount and a paid/received word, and
 *    never one that carries an OTP
 *  - everything stays in this app's private storage; nothing is sent anywhere
 */
public class PaymentNotificationService extends NotificationListenerService {

    static final String PREFS = "auto_entry";
    static final String KEY_ENABLED = "enabled";
    static final String KEY_SMS = "include_sms";
    static final String KEY_QUEUE = "queue";
    private static final int MAX_QUEUE = 300;
    private static final Object LOCK = new Object();

    private static final Set<String> PAYMENT_APPS = new HashSet<>(Arrays.asList(
        "com.google.android.apps.nbu.paisa.user", // Google Pay
        "com.phonepe.app",
        "net.one97.paytm",
        "in.org.npci.upiapp", // BHIM
        "com.dreamplug.androidapp", // CRED
        "com.naviapp",
        "money.super.payments"
    ));

    private static final Set<String> SMS_APPS = new HashSet<>(Arrays.asList(
        "com.google.android.apps.messaging",
        "com.samsung.android.messaging",
        "com.android.mms",
        "com.android.messaging",
        "com.oneplus.mms",
        "com.coloros.mms",
        "com.truecaller"
    ));

    // Indian service SMS headers: "VM-HDFCBK", "AD-SBIUPI-S", "JX-ICICIT-T".
    private static final Pattern BANK_SENDER = Pattern.compile("(?i)^[a-z]{2}-[a-z0-9]{3,9}(-[a-z])?$");
    private static final Pattern MONEY = Pattern.compile("(?i)(?:rs\\.?|inr|\u20B9)\\s?\\d");
    private static final Pattern MOVED = Pattern.compile("(?i)\\b(paid|sent|received|credited|debited|spent|withdrawn|transferred|deposited|payment)\\b");
    private static final Pattern SECRET = Pattern.compile("(?i)\\botp\\b|one.?time.?pass|verification code|\\bcvv\\b");

    interface Listener {
        void onPaymentCaptured();
    }

    private static volatile Listener listener;

    static void setListener(Listener next) {
        listener = next;
    }

    static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        try {
            if (sbn == null || sbn.getNotification() == null) return;
            SharedPreferences prefs = prefs(this);
            if (!prefs.getBoolean(KEY_ENABLED, false)) return;

            String pkg = sbn.getPackageName();
            boolean paymentApp = PAYMENT_APPS.contains(pkg);
            boolean smsApp = !paymentApp && prefs.getBoolean(KEY_SMS, false) && SMS_APPS.contains(pkg);
            if (!paymentApp && !smsApp) return;

            Notification n = sbn.getNotification();
            if ((n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;
            Bundle extras = n.extras;
            if (extras == null) return;

            String title = text(extras.getCharSequence(Notification.EXTRA_TITLE));
            String body = text(extras.getCharSequence(Notification.EXTRA_BIG_TEXT));
            if (body.isEmpty()) body = text(extras.getCharSequence(Notification.EXTRA_TEXT));
            if (smsApp && !BANK_SENDER.matcher(title.trim()).matches()) return;

            String all = title + " " + body;
            if (SECRET.matcher(all).find()) return;
            if (!MONEY.matcher(all).find() || !MOVED.matcher(all).find()) return;

            JSONObject item = new JSONObject();
            // The same alert is often re-posted when it is updated: one id, one entry.
            item.put("id", pkg + ":" + sbn.getKey().hashCode() + ":" + all.hashCode());
            item.put("pkg", pkg);
            item.put("sms", smsApp);
            item.put("title", title);
            item.put("text", body);
            item.put("time", sbn.getPostTime());
            if (enqueue(prefs, item)) {
                Listener current = listener;
                if (current != null) current.onPaymentCaptured();
            }
        } catch (Exception ignored) {
            // A malformed notification must never crash the listener.
        }
    }

    private static String text(CharSequence value) {
        return value == null ? "" : value.toString();
    }

    private static boolean enqueue(SharedPreferences prefs, JSONObject item) throws JSONException {
        synchronized (LOCK) {
            JSONArray queue = readQueue(prefs);
            String id = item.getString("id");
            for (int i = 0; i < queue.length(); i++) {
                JSONObject old = queue.optJSONObject(i);
                if (old != null && id.equals(old.optString("id"))
                    && Math.abs(item.getLong("time") - old.optLong("time")) < 60 * 60 * 1000L) {
                    return false;
                }
            }
            queue.put(item);
            JSONArray kept = new JSONArray();
            for (int i = Math.max(0, queue.length() - MAX_QUEUE); i < queue.length(); i++) kept.put(queue.get(i));
            prefs.edit().putString(KEY_QUEUE, kept.toString()).commit();
            return true;
        }
    }

    static JSONArray readQueue(SharedPreferences prefs) {
        try {
            return new JSONArray(prefs.getString(KEY_QUEUE, "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    /** Removes the items the app has saved, keeping any that arrived meanwhile. */
    static void acknowledge(SharedPreferences prefs, Set<String> stamps) {
        synchronized (LOCK) {
            JSONArray queue = readQueue(prefs);
            JSONArray kept = new JSONArray();
            for (int i = 0; i < queue.length(); i++) {
                JSONObject item = queue.optJSONObject(i);
                if (item != null && !stamps.contains(item.optString("id") + "@" + item.optLong("time"))) kept.put(item);
            }
            prefs.edit().putString(KEY_QUEUE, kept.toString()).commit();
        }
    }
}
