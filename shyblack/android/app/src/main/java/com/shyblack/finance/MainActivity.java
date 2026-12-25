package com.shyblack.finance;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(DownloadStoragePlugin.class);
        registerPlugin(AutoEntryPlugin.class);
        registerPlugin(GoogleLoginPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
