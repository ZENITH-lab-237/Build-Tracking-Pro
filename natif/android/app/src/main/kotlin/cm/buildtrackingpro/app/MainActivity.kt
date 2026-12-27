package cm.buildtrackingpro.app

import android.content.Context
import android.os.Bundle
import android.view.WindowManager
import io.flutter.embedding.android.FlutterFragmentActivity
import io.flutter.embedding.engine.FlutterEngine

/**
 * Activité principale de Build Tracking Pro (Android).
 *
 * FLAG_SECURE : l'écran de l'application ne peut pas être capturé (capture d'écran, enregistrement,
 * partage d'écran) et il est masqué dans la liste des applications récentes. Les montants, marges et
 * messages ne peuvent donc pas fuiter par une capture ou par une application espionne.
 *
 * FlutterFragmentActivity (et non FlutterActivity) : nécessaire à l'empreinte digitale (BiometricPrompt).
 *
 * MOTEUR CONSERVÉ : Android recrée l'écran d'une application ouverte quand le thème, le fond d'écran ou
 * l'épaisseur du texte change. Sans précaution, l'application repartirait de zéro et la saisie en cours
 * serait perdue. Le moteur Flutter est donc gardé pendant cette recréation, et SEULEMENT pendant elle :
 * dès qu'on quitte l'application, il est détruit (rien ne reste déverrouillé en mémoire).
 */
class MainActivity : FlutterFragmentActivity() {
    companion object {
        private var moteur: FlutterEngine? = null
        private var proprietaire: MainActivity? = null
    }

    override fun provideFlutterEngine(context: Context): FlutterEngine =
        moteur ?: FlutterEngine(context.applicationContext).also { moteur = it }

    override fun onCreate(savedInstanceState: Bundle?) {
        window.setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE)
        proprietaire = this
        super.onCreate(savedInstanceState)
    }

    override fun onDestroy() {
        super.onDestroy()
        if (!isChangingConfigurations && proprietaire === this) {
            moteur?.destroy()
            moteur = null
            proprietaire = null
        }
    }
}
