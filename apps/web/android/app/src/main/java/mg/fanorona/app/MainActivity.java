package mg.fanorona.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Plugins that live in this app must be registered before the bridge starts.
        registerPlugin(UpdaterPlugin.class);
        registerPlugin(LocalGamePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
