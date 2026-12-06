# R8 rules for Sellio's release build (minifyEnabled in build.gradle), on top of Android's defaults
# (proguard-android-optimize.txt) and the rules each library brings with it. Capacitor's own keep
# its plugin classes and their @PluginMethod methods; Firebase, Google sign-in and the install
# referrer bring theirs. .github/scripts/android-r8-check.sh checks the result on every build.

# Capacitor finds a plugin's name and permissions by reading its @CapacitorPlugin, @Permission
# and @PluginMethod annotations at run time. R8's full mode drops annotation types that no code
# refers to directly, and below Capacitor 8.6.0 (Sellio is on 8.5.3) that breaks permission
# checks: Bluetooth printers, push alerts (ionic-team/capacitor#8589; 8.6.0 ships this rule).
-keep @interface com.getcapacitor.** { *; }

# Live updates (@capgo/capacitor-updater): the rules the updater asks for. Its own
# proguard-rules.pro isn't passed on to apps, so they're here.
-keep class ee.forgr.capacitor_updater.** { *; }
-keep class com.getcapacitor.Bridge {
    com.getcapacitor.MessageHandler msgHandler;
}
-keep class com.getcapacitor.MessageHandler { *; }
-keep class com.getcapacitor.PluginCall {
    <init>(com.getcapacitor.MessageHandler, java.lang.String, java.lang.String, java.lang.String, com.getcapacitor.JSObject);
}
-keep class * extends com.getcapacitor.PluginHandle {
    public void invoke(java.lang.String, com.getcapacitor.PluginCall);
}

# Readable crash reports: line numbers stay (Play turns the renamed names back with the mapping
# file that travels inside the app bundle), the source file names don't.
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile
