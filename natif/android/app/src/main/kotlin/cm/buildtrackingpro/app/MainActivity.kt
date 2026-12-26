package cm.buildtrackingpro.app

import android.os.Bundle
import android.view.WindowManager
import io.flutter.embedding.android.FlutterFragmentActivity

/**
 * Activité principale de Build Tracking Pro (Android).
 *
 * FLAG_SECURE : l'écran de l'application ne peut pas être capturé (capture d'écran, enregistrement,
 * partage d'écran) et il est masqué dans la liste des applications récentes. Les montants, marges et
 * messages ne peuvent donc pas fuiter par une capture ou par une application espionne.
 *
 * FlutterFragmentActivity (et non FlutterActivity) : nécessaire à l'empreinte digitale (BiometricPrompt).
 */
class MainActivity : FlutterFragmentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        window.setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE)
        super.onCreate(savedInstanceState)
    }
}
