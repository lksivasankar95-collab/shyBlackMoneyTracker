package com.shyblack.finance;

import android.annotation.SuppressLint;
import android.os.CancellationSignal;
import android.provider.Settings;

import androidx.annotation.NonNull;
import androidx.core.content.ContextCompat;
import androidx.credentials.ClearCredentialStateRequest;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.ClearCredentialException;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.credentials.exceptions.NoCredentialException;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

/** Google's account picker, and the phone id that limits free trials to one per phone. */
@CapacitorPlugin(name = "GoogleLogin")
public class GoogleLoginPlugin extends Plugin {

    /** Comes from google-services.json. Empty until that file is added to the project. */
    @SuppressLint("DiscouragedApi")
    private String webClientId() {
        int id = getContext().getResources()
            .getIdentifier("default_web_client_id", "string", getContext().getPackageName());
        return id == 0 ? "" : getContext().getString(id);
    }

    @PluginMethod
    public void signIn(PluginCall call) {
        String clientId = webClientId();
        String nonce = call.getString("nonce", "");
        if (clientId.isEmpty()) {
            call.reject("google-services.json is missing", "not_configured");
            return;
        }
        if (nonce.isEmpty()) {
            call.reject("nonce is required", "failed");
            return;
        }
        GetCredentialRequest request = new GetCredentialRequest.Builder()
            .addCredentialOption(new GetSignInWithGoogleOption.Builder(clientId).setNonce(nonce).build())
            .build();
        CredentialManager.create(getContext()).getCredentialAsync(
            getActivity(), request, new CancellationSignal(), ContextCompat.getMainExecutor(getContext()),
            new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                @Override
                public void onResult(GetCredentialResponse response) {
                    Credential credential = response.getCredential();
                    if (!GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(credential.getType())) {
                        call.reject("Unexpected credential", "failed");
                        return;
                    }
                    try {
                        JSObject out = new JSObject();
                        out.put("idToken", GoogleIdTokenCredential.createFrom(credential.getData()).getIdToken());
                        call.resolve(out);
                    } catch (Exception e) {
                        call.reject("Unreadable Google token", "failed");
                    }
                }

                @Override
                public void onError(@NonNull GetCredentialException e) {
                    String code = e instanceof GetCredentialCancellationException ? "cancelled"
                        : e instanceof NoCredentialException ? "no_google" : "failed";
                    call.reject(String.valueOf(e.getMessage()), code);
                }
            });
    }

    /** Forgets the chosen account, so the next login asks which one to use. */
    @PluginMethod
    public void signOut(PluginCall call) {
        CredentialManager.create(getContext()).clearCredentialStateAsync(
            new ClearCredentialStateRequest(), new CancellationSignal(), ContextCompat.getMainExecutor(getContext()),
            new CredentialManagerCallback<Void, ClearCredentialException>() {
                @Override
                public void onResult(Void result) {
                    call.resolve();
                }

                @Override
                public void onError(@NonNull ClearCredentialException e) {
                    call.reject(String.valueOf(e.getMessage()), "failed");
                }
            });
    }

    /** Stays the same after a reinstall; the server stores only a hash of it. */
    @SuppressLint("HardwareIds")
    @PluginMethod
    public void getDeviceId(PluginCall call) {
        JSObject out = new JSObject();
        out.put("id", Settings.Secure.getString(getContext().getContentResolver(), Settings.Secure.ANDROID_ID));
        call.resolve(out);
    }
}
