package pl.monter.podlogi;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.SharedPreferences;

import com.google.android.play.core.appupdate.AppUpdateInfo;
import com.google.android.play.core.appupdate.AppUpdateManager;
import com.google.android.play.core.appupdate.AppUpdateManagerFactory;
import com.google.android.play.core.appupdate.AppUpdateOptions;
import com.google.android.play.core.install.InstallStateUpdatedListener;
import com.google.android.play.core.install.model.AppUpdateType;
import com.google.android.play.core.install.model.InstallStatus;
import com.google.android.play.core.install.model.UpdateAvailability;
import com.google.android.play.core.review.ReviewManager;
import com.google.android.play.core.review.ReviewManagerFactory;

/**
 * Wersja ze Sklepu Play: gdy w sklepie jest nowsza wersja, od razu pokazujemy okno Google Play „Dostępna aktualizacja”
 * (aktualizacja elastyczna – pobiera się w tle, można dalej pracować), a po pobraniu pytamy o ponowne uruchomienie.
 * Odmowa: ta sama wersja nie jest proponowana ponownie przez 2 dni.
 */
final class StoreUpdates {
    static final int REQ = 4720;
    private static final long ASK_AGAIN_MS = 2L * 24 * 3600 * 1000;

    private final Activity act;
    private final AppUpdateManager mgr;
    private final SharedPreferences prefs;
    private boolean offered;      // w tym uruchomieniu już pokazaliśmy okno sklepu
    private int offeredCode;
    private AlertDialog restartDialog;
    private final InstallStateUpdatedListener listener = (state) -> {
        if (state.installStatus() == InstallStatus.DOWNLOADED) promptRestart();
    };

    StoreUpdates(Activity a) {
        act = a;
        mgr = AppUpdateManagerFactory.create(a);
        prefs = a.getSharedPreferences("store-updates", Activity.MODE_PRIVATE);
        mgr.registerListener(listener);
    }

    private boolean reported; // błąd sklepu zgłaszamy do panelu raz na uruchomienie

    /** Przy starcie i po każdym powrocie do aplikacji. */
    void onResume() {
        mgr.getAppUpdateInfo()
                .addOnSuccessListener(this::handle)
                .addOnFailureListener((e) -> report(e)); // np. brak Sklepu Play – okna nie ma, ale błąd trafia do panelu
    }

    /** Przycisk „Sprawdź aktualizacje”: pytamy sklep od razu. Brak nowej wersji albo błąd – otwieramy stronę w Sklepie Play
     *  (sklep bywa szybszy niż jego odpowiedź dla aplikacji, a tam widać przycisk „Aktualizuj”). */
    void checkNow() {
        mgr.getAppUpdateInfo()
                .addOnSuccessListener((info) -> {
                    if (info.installStatus() == InstallStatus.DOWNLOADED) { promptRestart(); return; }
                    if (info.updateAvailability() == UpdateAvailability.UPDATE_AVAILABLE && info.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE)) {
                        prefs.edit().remove("declined").apply();
                        offered = false;
                        handle(info);
                        if (offered) return;
                    } else if (info.updateAvailability() == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS) {
                        return; // pobiera się – po pobraniu zapytamy o ponowne uruchomienie
                    }
                    openStore(Tr.t("Sklep Play nie zgłasza nowej wersji – otwieram stronę Floorsio w sklepie"));
                })
                .addOnFailureListener((e) -> {
                    report(e);
                    openStore(Tr.t("Nie udało się sprawdzić aktualizacji – otwieram stronę Floorsio w Sklepie Play"));
                });
    }

    void openPage() { openStore(null); }

    /** Okno oceny (Play In-App Review). Sklep sam pilnuje limitu i nie mówi, czy okno się pokazało. */
    void askReview() {
        ReviewManager rm = ReviewManagerFactory.create(act);
        rm.requestReviewFlow().addOnSuccessListener((info) -> { if (!act.isFinishing()) rm.launchReviewFlow(act, info); });
    }

    private void openStore(String msg) {
        act.runOnUiThread(() -> {
            if (msg != null) android.widget.Toast.makeText(act, msg, android.widget.Toast.LENGTH_LONG).show();
            String id = act.getPackageName();
            try {
                act.startActivity(new android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse("market://details?id=" + id)));
            } catch (Exception e) {
                try { act.startActivity(new android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse("https://play.google.com/store/apps/details?id=" + id))); } catch (Exception ignored) { }
            }
        });
    }

    private void report(Exception e) {
        if (reported || !(act instanceof MainActivity)) return;
        reported = true;
        ((MainActivity) act).reportNative("Sklep Play – sprawdzanie aktualizacji: " + e);
    }

    private void handle(AppUpdateInfo info) {
        if (act.isFinishing()) return;
        if (info.installStatus() == InstallStatus.DOWNLOADED) { promptRestart(); return; }
        if (offered || info.updateAvailability() != UpdateAvailability.UPDATE_AVAILABLE || !info.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE)) return;
        int code = info.availableVersionCode();
        if (prefs.getInt("declined", 0) == code && System.currentTimeMillis() - prefs.getLong("declinedAt", 0) < ASK_AGAIN_MS) return;
        offered = true;
        offeredCode = code;
        try {
            mgr.startUpdateFlowForResult(info, act, AppUpdateOptions.newBuilder(AppUpdateType.FLEXIBLE).build(), REQ);
        } catch (Exception e) {
            offered = false;
        }
    }

    /** Wynik okna sklepu: odmowa = nie pytamy o tę wersję przez 2 dni. */
    void onActivityResult(int res) {
        if (res != Activity.RESULT_OK && offeredCode != 0) {
            prefs.edit().putInt("declined", offeredCode).putLong("declinedAt", System.currentTimeMillis()).apply();
        }
    }

    private void promptRestart() {
        act.runOnUiThread(() -> {
            if (act.isFinishing() || (restartDialog != null && restartDialog.isShowing())) return;
            restartDialog = new AlertDialog.Builder(act)
                    .setTitle(Tr.t("Nowa wersja Floorsio jest gotowa"))
                    .setMessage(Tr.t("Aktualizacja została pobrana. Uruchom aplikację ponownie, żeby ją zainstalować – Twoje dane zostają."))
                    .setPositiveButton(Tr.t("Uruchom ponownie"), (d, w) -> mgr.completeUpdate())
                    .setNegativeButton(Tr.t("Później"), null)
                    .create();
            restartDialog.show();
        });
    }

    void destroy() {
        mgr.unregisterListener(listener);
        if (restartDialog != null) restartDialog.dismiss();
    }
}
