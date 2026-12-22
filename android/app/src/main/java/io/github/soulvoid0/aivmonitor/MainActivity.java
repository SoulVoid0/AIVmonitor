package io.github.soulvoid0.aivmonitor;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    /** While the app is on screen it does its own checking, so the background job stands down. */
    static volatile boolean visible = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(VillagePlugin.class);
        super.onCreate(savedInstanceState);
        CheckWorker.schedule(this);
    }

    @Override
    public void onResume() {
        super.onResume();
        visible = true;
    }

    @Override
    public void onPause() {
        visible = false;
        super.onPause();
    }
}
