# Règles R8 de Build Tracking Pro.
# Appels WebRTC : classes appelées depuis le code natif (ne pas renommer)
-keep class org.webrtc.** { *; }
-dontwarn org.webrtc.**
# Fenêtre intégrée (anti-robot)
-keep class com.pichillilorenzo.flutter_inappwebview_android.** { *; }
# Journaux de débogage retirés de l'APK de production
-assumenosideeffects class android.util.Log {
    public static *** d(...);
    public static *** v(...);
}
