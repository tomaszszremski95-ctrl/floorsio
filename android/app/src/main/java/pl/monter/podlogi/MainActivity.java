package pl.monter.podlogi;

import android.Manifest;
import android.app.Activity;
import android.bluetooth.BluetoothAdapter;
import android.speech.RecognizerIntent;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.provider.CalendarContract;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;


import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class MainActivity extends Activity {
    static final String HOST = "appassets.androidplatform.net";
    static final String START = "https://" + HOST + "/index.html";
    /** Skąd pobieramy aktualne pliki aplikacji (te same co w wersji web). Dane w telefonie zostają pod adresem HOST. */
    static final String WEB = "https://floorsio.pl/app/";
    private static final int FILE_REQ = 4711;
    private static final int VOICE_REQ = 4712;
    private static final int BT_PERM_REQ = 4713;
    private static final int BT_ON_REQ = 4714;
    private RangeFinder rangeFinder;
    private Runnable pendingBt;   // akcja Bluetooth czekająca na zgodę / włączenie BT
    /** Aktualizacje pobieramy wyłącznie z serwera aplikacji. */
    static final String UPDATE_HOST = "monter.vault3r.pl";
    static final String UPDATE_HOST2 = "floorsio.pl";
    private File pendingApk;      // pobrana aktualizacja czekająca na zgodę „instaluj z tej aplikacji”
    private volatile boolean downloading = false;
    private StoreUpdates storeUpdates; // wersja ze Sklepu Play: okno „Dostępna aktualizacja” (w APK ze strony nic nie robi)

    private WebView web;
    private WebView printView; // trzymamy referencję na czas drukowania
    private ValueCallback<Uri[]> fileCallback;
    private Uri cameraUri;
    private File cameraFile;
    private FrameLayout root;
    private boolean darkUi = false;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Tr.lang = getSharedPreferences("floorio", MODE_PRIVATE).getString("lang", "pl");
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.WHITE);
        cleanCamera();
        // pamięć plików aplikacji pobranych z floorsio.pl – na start bez internetu
        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        setupSystemBars(root);
        storeUpdates = new StoreUpdates(this);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setTextZoom(100);
        s.setMediaPlaybackRequiresUserGesture(true);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.addJavascriptInterface(new Bridge(), "AndroidBridge");

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                return serve(req);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (HOST.equals(u.getHost())) return false;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, u));
                } catch (ActivityNotFoundException e) {
                    toast(Tr.t("Brak aplikacji do otwarcia: ") + u.getScheme());
                }
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                String[] types = params.getAcceptTypes();
                boolean images = types != null && types.length > 0 && types[0] != null && types[0].startsWith("image");
                boolean multiple = params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE;
                Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
                pick.addCategory(Intent.CATEGORY_OPENABLE);
                pick.setType(images ? "image/*" : "*/*");
                if (multiple) pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                Intent chooser = Intent.createChooser(pick, Tr.t(images ? "Zdjęcie: aparat lub galeria" : "Wybierz plik"));
                cameraUri = null;
                cameraFile = null;
                if (images) {
                    try {
                        File dir = new File(getCacheDir(), "camera");
                        //noinspection ResultOfMethodCallIgnored
                        dir.mkdirs();
                        File f = new File(dir, "foto_" + System.currentTimeMillis() + ".jpg");
                        cameraFile = f;
                        cameraUri = Uri.parse("content://" + ShareProvider.AUTHORITY + "/camera/" + f.getName());
                        Intent cam = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                        cam.putExtra(MediaStore.EXTRA_OUTPUT, cameraUri);
                        cam.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        cam.setClipData(ClipData.newRawUri("foto", cameraUri));
                        chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{cam});
                    } catch (Exception e) {
                        cameraUri = null;
                    }
                }
                try {
                    startActivityForResult(chooser, FILE_REQ);
                } catch (ActivityNotFoundException e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });

        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
        }
        if (state != null) web.restoreState(state);
        else web.loadUrl(START);
    }

    private void setupSystemBars(View root) {
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                android.graphics.Insets ime = insets.getInsets(WindowInsets.Type.ime());
                v.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, ime.bottom));
                return WindowInsets.CONSUMED;
            });
        }
        applyBars(false);
    }

    /** Kolory pasków systemowych zgodne z motywem aplikacji (jasny / ciemny). */
    @SuppressWarnings("deprecation")
    private void applyBars(boolean dark) {
        darkUi = dark;
        int bg = dark ? Color.rgb(29, 28, 26) : Color.WHITE;
        if (root != null) root.setBackgroundColor(bg);
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController c = getWindow().getInsetsController();
            int light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            if (c != null) c.setSystemBarsAppearance(dark ? 0 : light, light);
        } else {
            getWindow().setStatusBarColor(bg);
            getWindow().setNavigationBarColor(bg);
            getWindow().getDecorView().setSystemUiVisibility(dark ? 0 : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        }
    }

    private boolean systemDark() {
        return (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }

    @Override
    public void onConfigurationChanged(Configuration c) {
        super.onConfigurationChanged(c);
        if (web != null) web.evaluateJavascript("window.__systemTheme && window.__systemTheme(" + systemDark() + ")", null);
    }

    private void cleanCamera() {
        File dir = new File(getCacheDir(), "camera");
        File[] list = dir.listFiles();
        if (list == null) return;
        long old = System.currentTimeMillis() - 24L * 3600 * 1000;
        for (File f : list) if (f.lastModified() < old) //noinspection ResultOfMethodCallIgnored
            f.delete();
    }

    /**
     * Pliki aplikacji pod adresem https://appassets.androidplatform.net/ (ten adres się nie zmienia, więc dane w telefonie zostają).
     * Najpierw aktualna wersja z floorsio.pl/app/, bez internetu – ostatnia pobrana (pamięć HTTP), a gdy jej brak – wersja wbudowana w APK.
     * Dzięki temu poprawki w aplikacji docierają bez wydawania nowego APK.
     * Wersja ze Sklepu Play (flavor "play") działa wyłącznie na plikach wbudowanych w pakiet –
     * nowe wersje przychodzą przez sklep, a z serwerem łączy się tylko synchronizacja konta.
     */
    private WebResourceResponse serve(WebResourceRequest req) {
        Uri uri = req.getUrl();
        if (!HOST.equals(uri.getHost())) return null;
        String path = uri.getPath();
        if (path == null || path.equals("/") || path.isEmpty()) path = "/index.html";
        if (path.contains("..")) return null;
        // service worker strony nie jest potrzebny – pamięć offline robi aplikacja
        if (path.equals("/sw.js")) return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
        if (!"play".equals(BuildConfig.FLAVOR) && "GET".equals(req.getMethod()) && path.matches("/(index\\.html|app\\.js|app\\.css|manifest\\.webmanifest|icon[\\w.-]*)")) {
            String q = uri.getEncodedQuery();
            WebResourceResponse r = remote(path.substring(1), q);
            if (r != null) return r;
        }
        return serveAsset(uri);
    }

    /** Kopia ostatnio pobranej wersji (strona + app.js + app.css) – bez sieci otwieramy dokładnie ją. */
    private File webDir() {
        File d = new File(getFilesDir(), "web");
        //noinspection ResultOfMethodCallIgnored
        d.mkdirs();
        return d;
    }

    private static final Pattern ASSET_VER = Pattern.compile("app\\.(js|css)\\?v=([\\w-]+)");

    /**
     * Plik aplikacji z floorsio.pl; po pobraniu zapisujemy kopię. Bez sieci – zapisana kopia,
     * ale strona tylko wtedy, gdy mamy też jej app.js i app.css. null = pliki wbudowane w APK.
     */
    private WebResourceResponse remote(String name, String query) {
        boolean page = name.equals("index.html");
        String ver = query != null && query.startsWith("v=") ? query.substring(2).replaceAll("[^\\w-]", "") : "";
        boolean keep = !ver.isEmpty() && (name.equals("app.js") || name.equals("app.css"));
        String[] mime = new String[1];
        byte[] data = download(WEB + (page ? "" : name) + (query != null ? "?" + query : ""), page, mime);
        if (data != null && !trusted(name, data)) data = null; // brak ważnego podpisu – jak bez sieci
        if (data != null) {
            if (page) save("index.html", data);
            else if (keep) prune(name + ".", save(name + "." + ver, data));
            return new WebResourceResponse(mime[0], "utf-8", new ByteArrayInputStream(data));
        }
        File f = page ? completePage() : keep ? new File(webDir(), name + "." + ver) : null;
        if (f == null || !f.isFile()) return null;
        try {
            return new WebResourceResponse(page ? "text/html" : name.endsWith(".js") ? "text/javascript" : "text/css", "utf-8", new FileInputStream(f));
        } catch (Exception e) {
            return null;
        }
    }

    // Podpis plików aplikacji z serwera (build.mjs → app/web-sig.json): kod uruchamiamy tylko wtedy, gdy jego skrót
    // jest na liście podpisanej kluczem wydawcy. Klucz prywatny nie leży na serwerze, więc podmieniony tam kod się
    // nie uruchomi – zostaje ostatnia sprawdzona kopia albo wersja wbudowana. Klucz publiczny = deploy/web-podpis.pub.pem.
    private static final String WEB_SIG_KEY =
            "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAENA4YvaeJJ+R5EVqSuE5Bfny/GMJK9IaZeLsvXZ7Ut5z2pHv3TvDpHCR+/i+jejVJXKGyvDtuaWnmpZvub+JsAw==";
    private static final java.util.Set<String> SIGNED = new java.util.HashSet<>(java.util.Arrays.asList("index.html", "app.js", "app.css"));
    private JSONObject webSig; // ostatnia sprawdzona lista skrótów

    private synchronized boolean trusted(String name, byte[] data) {
        if (!SIGNED.contains(name)) return true; // ikony i manifest – nie uruchamiają kodu
        String have = sha256Hex(data);
        // najpierw zapamiętana lista; gdy plik do niej nie pasuje (nowsze wydanie) – pobieramy listę jeszcze raz
        for (int i = 0; i < 2; i++) {
            if (webSig == null || i == 1) webSig = fetchSig();
            if (webSig == null) return false;
            JSONObject files = webSig.optJSONObject("files");
            if (files != null && have.equals(files.optString(name, ""))) return true;
        }
        return false;
    }

    private JSONObject fetchSig() {
        try {
            byte[] d = download(WEB + "web-sig.json", false, new String[1]);
            if (d == null) return null;
            JSONObject o = new JSONObject(new String(d, StandardCharsets.UTF_8));
            String payload = o.getString("payload");
            java.security.PublicKey pk = java.security.KeyFactory.getInstance("EC")
                    .generatePublic(new java.security.spec.X509EncodedKeySpec(Base64.decode(WEB_SIG_KEY, Base64.DEFAULT)));
            java.security.Signature s = java.security.Signature.getInstance("SHA256withECDSA");
            s.initVerify(pk);
            s.update(payload.getBytes(StandardCharsets.UTF_8));
            if (!s.verify(Base64.decode(o.getString("sig"), Base64.DEFAULT))) return null;
            JSONObject p = new JSONObject(payload);
            // bez cofania: starsza (choć podpisana) wersja niż ostatnio przyjęta jest odrzucana
            String created = p.optString("created", "");
            android.content.SharedPreferences prefs = getSharedPreferences("web-sig", MODE_PRIVATE);
            if (created.isEmpty() || created.compareTo(prefs.getString("created", "")) < 0) return null;
            prefs.edit().putString("created", created).apply();
            return p;
        } catch (Exception e) {
            return null;
        }
    }

    private static String sha256Hex(byte[] data) {
        try {
            byte[] h = java.security.MessageDigest.getInstance("SHA-256").digest(data);
            StringBuilder sb = new StringBuilder(h.length * 2);
            for (byte b : h) sb.append(String.format("%02x", b));
            return sb.toString();
        } catch (Exception e) {
            return "";
        }
    }

    /** Błąd z kodu Androida (np. Sklepu Play) do panelu administratora – przez zgłaszanie błędów strony (errors.js). */
    void reportNative(String msg) {
        runOnUiThread(() -> {
            if (web != null) web.evaluateJavascript("window.__reportNative && window.__reportNative(" + JSONObject.quote(String.valueOf(msg)) + ")", null);
        });
    }

    /** Zapisana strona, o ile są zapisane wszystkie pliki, do których się odwołuje. */
    private File completePage() {
        File f = new File(webDir(), "index.html");
        if (!f.isFile()) return null;
        try (InputStream in = new FileInputStream(f)) {
            Matcher m = ASSET_VER.matcher(new String(readAll(in), StandardCharsets.UTF_8));
            int found = 0;
            while (m.find()) {
                if (!new File(webDir(), "app." + m.group(1) + "." + m.group(2)).isFile()) return null;
                found++;
            }
            return found >= 2 ? f : null;
        } catch (Exception e) {
            return null;
        }
    }

    private String save(String name, byte[] data) {
        File tmp = new File(webDir(), name + ".tmp");
        try (FileOutputStream fo = new FileOutputStream(tmp)) {
            fo.write(data);
            fo.getFD().sync();
        } catch (Exception e) {
            //noinspection ResultOfMethodCallIgnored
            tmp.delete();
            return null;
        }
        //noinspection ResultOfMethodCallIgnored
        tmp.renameTo(new File(webDir(), name));
        return name;
    }

    /** Usuwa starsze wersje pliku (te same początki nazwy), zostawia keep. */
    private void prune(String prefix, String keep) {
        if (keep == null) return;
        File[] all = webDir().listFiles();
        if (all == null) return;
        for (File x : all)
            if (x.getName().startsWith(prefix) && !x.getName().equals(keep)) //noinspection ResultOfMethodCallIgnored
                x.delete();
    }

    private static byte[] readAll(InputStream in) throws java.io.IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        byte[] b = new byte[65536];
        int n;
        while ((n = in.read(b)) > 0) buf.write(b, 0, n);
        return buf.toByteArray();
    }

    /** Pobranie z sieci; null = brak sieci, błąd albo to nie nasza strona (np. logowanie do hotelowego Wi-Fi). */
    private byte[] download(String url, boolean page, String[] mimeOut) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(page ? 3000 : 8000);
            c.setReadTimeout(page ? 4000 : 20000);
            c.setInstanceFollowRedirects(false);
            c.setUseCaches(false);
            if (c.getResponseCode() != 200) return null;
            String type = c.getContentType();
            String mime = type == null ? "application/octet-stream" : type.split(";")[0].trim();
            byte[] data;
            try (InputStream in = c.getInputStream()) { data = readAll(in); }
            if (page && !(mime.equals("text/html") && new String(data, StandardCharsets.UTF_8).contains("app.js"))) return null;
            mimeOut[0] = mime;
            return data;
        } catch (Exception ignored) {
            return null; // brak sieci
        } finally {
            if (c != null) c.disconnect();
        }
    }

    /** Pliki wbudowane w APK (assets/www) – gdy nie ma sieci ani zapisanej kopii. */
    private WebResourceResponse serveAsset(Uri uri) {
        if (!HOST.equals(uri.getHost())) return null;
        String path = uri.getPath();
        if (path == null || path.equals("/") || path.isEmpty()) path = "/index.html";
        if (path.contains("..")) return null;
        try {
            InputStream in = getAssets().open("www" + path);
            String ext = MimeTypeMap.getFileExtensionFromUrl(path);
            String mime = "application/octet-stream";
            if ("html".equals(ext)) mime = "text/html";
            else if ("js".equals(ext)) mime = "text/javascript";
            else if ("css".equals(ext)) mime = "text/css";
            else if ("json".equals(ext)) mime = "application/json";
            else if ("png".equals(ext)) mime = "image/png";
            else if ("svg".equals(ext)) mime = "image/svg+xml";
            return new WebResourceResponse(mime, "utf-8", in);
        } catch (Exception e) {
            return null;
        }
    }

    private void handleBack() {
        web.evaluateJavascript("(window.__back ? window.__back() : false)", v -> {
            if (!"true".equals(v)) finish();
        });
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        handleBack();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    // ---------- dalmierz Bluetooth ----------
    private RangeFinder rf() {
        if (rangeFinder == null) rangeFinder = new RangeFinder(this, (type, data) -> runOnUiThread(() -> {
            if (web != null) web.evaluateJavascript("window.__ble && window.__ble(" + JSONObject.quote(type) + "," + data + ")", null);
        }));
        return rangeFinder;
    }

    private String[] btPerms() {
        return Build.VERSION.SDK_INT >= 31
                ? new String[]{Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT}
                : new String[]{Manifest.permission.ACCESS_FINE_LOCATION};
    }

    /** Uruchamia akcję Bluetooth po zgodzie na uprawnienia i włączeniu Bluetooth. */
    private void withBluetooth(Runnable action) {
        for (String p : btPerms()) {
            if (checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) {
                pendingBt = action;
                requestPermissions(btPerms(), BT_PERM_REQ);
                return;
            }
        }
        BluetoothAdapter a = rf().adapter();
        if (a == null) { btError("Ten telefon nie ma Bluetooth"); return; }
        if (!a.isEnabled()) {
            pendingBt = action;
            try {
                //noinspection MissingPermission
                startActivityForResult(new Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE), BT_ON_REQ);
            } catch (Exception e) {
                pendingBt = null;
                btError("Włącz Bluetooth w telefonie i spróbuj ponownie");
            }
            return;
        }
        action.run();
    }

    private void btError(String msg) {
        if (web != null) web.evaluateJavascript("window.__ble && window.__ble('error'," + JSONObject.quote(msg) + ")", null);
    }

    @Override
    public void onRequestPermissionsResult(int req, String[] perms, int[] results) {
        super.onRequestPermissionsResult(req, perms, results);
        if (req != BT_PERM_REQ) return;
        boolean ok = results.length > 0;
        for (int r : results) ok &= r == PackageManager.PERMISSION_GRANTED;
        Runnable a = pendingBt;
        pendingBt = null;
        if (ok && a != null) withBluetooth(a);
        else if (!ok) btError("Bez zgody na „Urządzenia w pobliżu” aplikacja nie połączy się z dalmierzem (Ustawienia → Aplikacje → Floorsio → Uprawnienia)");
    }

    @Override
    protected void onDestroy() {
        if (rangeFinder != null) rangeFinder.disconnect();
        if (storeUpdates != null) storeUpdates.destroy();
        if (web != null) {
            web.stopLoading();
            if (web.getParent() instanceof android.view.ViewGroup) ((android.view.ViewGroup) web.getParent()).removeView(web);
            web.destroy(); // bez zerowania pola – spóźnione wywołania z innych wątków nie mogą skończyć się NullPointerException
        }
        super.onDestroy();
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == StoreUpdates.REQ) {
            if (storeUpdates != null) storeUpdates.onActivityResult(res);
            return;
        }
        if (req == VOICE_REQ) {
            JSONArray arr = new JSONArray();
            if (res == RESULT_OK && data != null) {
                ArrayList<String> list = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
                if (list != null) for (String s : list) arr.put(s);
            }
            String js = arr.length() > 0 ? arr.toString() : "null";
            if (web != null) web.evaluateJavascript("window.__voice && window.__voice(" + js + ")", null);
            return;
        }
        if (req == BT_ON_REQ) {
            Runnable a = pendingBt;
            pendingBt = null;
            if (res == RESULT_OK && a != null) a.run();
            else btError("Bluetooth jest wyłączony");
            return;
        }
        if (req == FILE_REQ && fileCallback != null) {
            Uri[] result = null;
            if (res == RESULT_OK) {
                if (data != null && data.getClipData() != null && data.getClipData().getItemCount() > 0
                        && (cameraUri == null || !cameraUri.equals(data.getClipData().getItemAt(0).getUri()))) {
                    ClipData cd = data.getClipData();
                    result = new Uri[cd.getItemCount()];
                    for (int i = 0; i < cd.getItemCount(); i++) result[i] = cd.getItemAt(i).getUri();
                } else if (data != null && data.getData() != null) {
                    result = new Uri[]{data.getData()};
                } else if (cameraUri != null && cameraFile != null && cameraFile.exists() && cameraFile.length() > 0) {
                    result = new Uri[]{cameraUri};
                }
            }
            fileCallback.onReceiveValue(result);
            fileCallback = null;
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        web.evaluateJavascript("window.dispatchEvent(new Event('beforeunload'))", null);
    }

    @Override
    protected void onResume() {
        super.onResume();
        // wracamy z ustawień „Instaluj nieznane aplikacje” – jeśli zgoda jest, instalujemy od razu
        if (pendingApk != null && getPackageManager().canRequestPackageInstalls()) {
            File f = pendingApk;
            pendingApk = null;
            installApk(f);
        }
        if (storeUpdates != null) storeUpdates.onResume();
    }

    private void toast(String msg) {
        runOnUiThread(() -> Toast.makeText(this, Tr.t(msg), Toast.LENGTH_SHORT).show());
    }

    private void toastLong(String msg) {
        runOnUiThread(() -> Toast.makeText(this, Tr.t(msg), Toast.LENGTH_LONG).show());
    }

    private long myVersionCode() {
        try {
            PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
            return Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode;
        } catch (Exception e) {
            return 0;
        }
    }

    /** Pobiera APK (w tle), sprawdza że to nowsza wersja tej samej aplikacji i otwiera instalator. */
    private void downloadApk(Uri src, String name) {
        downloading = true;
        new Thread(() -> {
            File dir = new File(getCacheDir(), "update");
            try {
                //noinspection ResultOfMethodCallIgnored
                dir.mkdirs();
                File[] old = dir.listFiles();
                if (old != null) for (File o : old) //noinspection ResultOfMethodCallIgnored
                    o.delete();
                File f = new File(dir, name);
                HttpURLConnection c = (HttpURLConnection) new URL(src.toString()).openConnection();
                c.setConnectTimeout(15000);
                c.setReadTimeout(30000);
                c.setInstanceFollowRedirects(false);
                if (c.getResponseCode() != 200) throw new Exception("HTTP " + c.getResponseCode());
                try (InputStream in = c.getInputStream(); FileOutputStream out = new FileOutputStream(f)) {
                    byte[] buf = new byte[65536];
                    long total = 0;
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        out.write(buf, 0, n);
                        total += n;
                        if (total > 80L * 1024 * 1024) throw new Exception("za duży plik");
                    }
                } finally {
                    c.disconnect();
                }
                PackageInfo pi = getPackageManager().getPackageArchiveInfo(f.getAbsolutePath(), 0);
                long code = pi == null ? 0 : (Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode);
                if (pi == null || !getPackageName().equals(pi.packageName) || code <= myVersionCode()) {
                    //noinspection ResultOfMethodCallIgnored
                    f.delete();
                    toastLong("Pobrany plik nie jest nowszą wersją Floorsio");
                    return;
                }
                runOnUiThread(() -> {
                    if (getPackageManager().canRequestPackageInstalls()) {
                        installApk(f);
                    } else {
                        pendingApk = f;
                        toastLong("Zezwól tej aplikacji na instalowanie aktualizacji, potem wróć przyciskiem Wstecz");
                        try {
                            startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getPackageName())));
                        } catch (ActivityNotFoundException e) {
                            installApk(f);
                        }
                    }
                });
            } catch (Exception e) {
                toastLong("Nie udało się pobrać aktualizacji – sprawdź internet i spróbuj ponownie");
            } finally {
                downloading = false;
            }
        }).start();
    }

    private void installApk(File f) {
        Uri uri = Uri.parse("content://" + ShareProvider.AUTHORITY + "/update/" + Uri.encode(f.getName()));
        Intent i = new Intent(Intent.ACTION_VIEW);
        i.setDataAndType(uri, "application/vnd.android.package-archive");
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            startActivity(i);
        } catch (ActivityNotFoundException e) {
            toastLong("Brak instalatora pakietów w telefonie");
        }
    }

    private static String safe(String name) {
        String n = name == null ? "plik" : name.replaceAll("[^A-Za-z0-9._-]", "_");
        return n.isEmpty() ? "plik" : n;
    }

    /** Zapis do Pobranych (Android 10+: MediaStore, starsze: katalog aplikacji). */
    private String writeDownload(String name, String mime, byte[] data) throws Exception {
        if (Build.VERSION.SDK_INT >= 29) {
            ContentValues cv = new ContentValues();
            cv.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
            cv.put(MediaStore.MediaColumns.MIME_TYPE, mime);
            cv.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Floorsio");
            Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
            if (uri == null) throw new Exception("MediaStore");
            try (OutputStream os = getContentResolver().openOutputStream(uri)) {
                os.write(data);
            }
            return "Pobrane/Floorsio/" + name;
        } else {
            File dir = new File(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "Floorsio");
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
            File f = new File(dir, name);
            try (FileOutputStream fo = new FileOutputStream(f)) {
                fo.write(data);
            }
            return f.getAbsolutePath();
        }
    }

    private Uri writeShareFile(String name, byte[] data) throws Exception {
        File dir = new File(getCacheDir(), "share");
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
        File f = new File(dir, name);
        try (FileOutputStream fo = new FileOutputStream(f)) {
            fo.write(data);
        }
        return Uri.parse("content://" + ShareProvider.AUTHORITY + "/" + Uri.encode(name));
    }

    /** Interfejs dostępny w JavaScript jako window.AndroidBridge */
    class Bridge {
        @JavascriptInterface
        public void shareText(String title, String text) {
            runOnUiThread(() -> {
                Intent i = new Intent(Intent.ACTION_SEND);
                i.setType("text/plain");
                i.putExtra(Intent.EXTRA_SUBJECT, title);
                i.putExtra(Intent.EXTRA_TEXT, text);
                startActivity(Intent.createChooser(i, title));
            });
        }

        @JavascriptInterface
        public String saveFile(String name, String mime, String b64) {
            try {
                return writeDownload(safe(name), mime, Base64.decode(b64, Base64.DEFAULT));
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public String shareFile(String name, String mime, String b64) {
            try {
                Uri uri = writeShareFile(safe(name), Base64.decode(b64, Base64.DEFAULT));
                runOnUiThread(() -> {
                    Intent i = new Intent(Intent.ACTION_SEND);
                    i.setType(mime);
                    i.putExtra(Intent.EXTRA_STREAM, uri);
                    i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    Intent ch = Intent.createChooser(i, name);
                    ch.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivity(ch);
                });
                return "ok";
            } catch (Exception e) {
                toast("Nie udało się udostępnić pliku");
                return "";
            }
        }

        /** Kopia zapasowa prosto na Dysk Google (okno „Prześlij na Dysk”); bez aplikacji Dysk – zwykłe „Udostępnij”. */
        @JavascriptInterface
        public String saveToDrive(String name, String mime, String b64) {
            try {
                String n = safe(name);
                Uri uri = writeShareFile(n, Base64.decode(b64, Base64.DEFAULT));
                Intent i = new Intent(Intent.ACTION_SEND);
                i.setType(mime);
                i.putExtra(Intent.EXTRA_STREAM, uri);
                i.putExtra(Intent.EXTRA_TITLE, n);
                i.setClipData(ClipData.newRawUri(n, uri));
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                Intent drive = new Intent(i).setPackage("com.google.android.apps.docs");
                boolean hasDrive = drive.resolveActivity(getPackageManager()) != null;
                runOnUiThread(() -> {
                    if (hasDrive) {
                        try { startActivity(drive); return; } catch (ActivityNotFoundException ignored) { /* niżej zwykłe udostępnianie */ }
                    }
                    Intent ch = Intent.createChooser(i, n);
                    ch.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivity(ch);
                });
                return hasDrive ? "drive" : "chooser";
            } catch (Exception e) {
                toast("Nie udało się udostępnić pliku");
                return "";
            }
        }

        @JavascriptInterface
        public void setLanguage(String lang) {
            String l = "uk".equals(lang) || "en".equals(lang) || "de".equals(lang) ? lang : "pl";
            Tr.lang = l;
            getSharedPreferences("floorio", MODE_PRIVATE).edit().putString("lang", l).apply();
        }

        @JavascriptInterface
        public void setDarkTheme(boolean dark) {
            runOnUiThread(() -> applyBars(dark));
        }

        @JavascriptInterface
        public boolean isSystemDark() {
            return systemDark();
        }

        @JavascriptInterface
        public long getVersionCode() {
            return myVersionCode();
        }

        /** Skąd jest aplikacja: "play" (Sklep Google Play – aktualizuje sklep) albo "direct" (plik APK ze strony). */
        @JavascriptInterface
        public String store() {
            return BuildConfig.FLAVOR;
        }

        /** Wersja ze Sklepu Play: sprawdź aktualizację teraz (okno sklepu albo strona aplikacji w Sklepie Play). */
        @JavascriptInterface
        public void checkStoreUpdate() {
            runOnUiThread(() -> { if (storeUpdates != null) storeUpdates.checkNow(); });
        }

        /** „Oceń w Sklepie Play”: otwiera stronę aplikacji w sklepie. */
        @JavascriptInterface
        public void openStorePage() {
            runOnUiThread(() -> { if (storeUpdates != null) storeUpdates.openPage(); });
        }

        /** Okno oceny Google Play po zakończonym zleceniu (o pokazaniu decyduje sklep; APK ze strony: nic). */
        @JavascriptInterface
        public void askReview() {
            runOnUiThread(() -> { if (storeUpdates != null) storeUpdates.askReview(); });
        }

        /** Krótka wibracja przy dotknięciu (respektuje ustawienia systemu). */
        @JavascriptInterface
        public void haptic(String kind) {
            int c = "long".equals(kind) ? HapticFeedbackConstants.LONG_PRESS
                    : "heavy".equals(kind) ? HapticFeedbackConstants.CONTEXT_CLICK
                    : HapticFeedbackConstants.KEYBOARD_TAP;
            runOnUiThread(() -> { if (web != null) web.performHapticFeedback(c); });
        }

        /** Pobiera aktualizację z serwera aplikacji i otwiera instalator. false = nie ten adres. */
        @JavascriptInterface
        public boolean downloadUpdate(String url, String name) {
            Uri u;
            try { u = Uri.parse(url); } catch (Exception e) { return false; }
            if ("play".equals(BuildConfig.FLAVOR)) return false; // wersję ze sklepu aktualizuje Google Play
            if (!"https".equals(u.getScheme()) || !(UPDATE_HOST.equals(u.getHost()) || UPDATE_HOST2.equals(u.getHost()))) return false;
            String n = safe(name);
            if (!n.endsWith(".apk")) n = n + ".apk";
            if (downloading) { toast("Aktualizacja już się pobiera…"); return true; }
            downloadApk(u, n);
            return true;
        }

        /** Rozpoznawanie mowy (systemowe okno Google). Wynik: window.__voice([warianty]) albo null. */
        @JavascriptInterface
        public void voice(String prompt) {
            runOnUiThread(() -> {
                Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "uk".equals(Tr.lang) ? "uk-UA" : "en".equals(Tr.lang) ? "en-GB" : "de".equals(Tr.lang) ? "de-DE" : "pl-PL");
                i.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5);
                i.putExtra(RecognizerIntent.EXTRA_PROMPT, prompt == null ? "Powiedz wymiar" : prompt);
                try {
                    startActivityForResult(i, VOICE_REQ);
                } catch (ActivityNotFoundException e) {
                    toastLong("Brak rozpoznawania mowy w telefonie (zainstaluj aplikację Google)");
                    web.evaluateJavascript("window.__voice && window.__voice(null)", null);
                }
            });
        }

        @JavascriptInterface
        public void bleScan() { runOnUiThread(() -> withBluetooth(() -> rf().scan())); }

        @JavascriptInterface
        public void bleStop() { runOnUiThread(() -> rf().stopScan()); }

        @JavascriptInterface
        public void bleConnect(String addr) { runOnUiThread(() -> withBluetooth(() -> rf().connect(addr))); }

        @JavascriptInterface
        public void bleDisconnect() { runOnUiThread(() -> { if (rangeFinder != null) rangeFinder.disconnect(); }); }

        /** Otwiera kalendarz telefonu z wypełnionym wydarzeniem (użytkownik zatwierdza w kalendarzu). */
        @JavascriptInterface
        public void addCalendarEvent(String title, String location, String desc, double begin, double end, boolean allDay) {
            runOnUiThread(() -> {
                Intent i = new Intent(Intent.ACTION_INSERT).setData(CalendarContract.Events.CONTENT_URI)
                        .putExtra(CalendarContract.Events.TITLE, title)
                        .putExtra(CalendarContract.Events.EVENT_LOCATION, location)
                        .putExtra(CalendarContract.Events.DESCRIPTION, desc)
                        .putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, (long) begin)
                        .putExtra(CalendarContract.EXTRA_EVENT_END_TIME, (long) end)
                        .putExtra(CalendarContract.EXTRA_EVENT_ALL_DAY, allDay);
                try {
                    startActivity(i);
                } catch (ActivityNotFoundException e) {
                    toast("Brak aplikacji kalendarza");
                }
            });
        }

        @JavascriptInterface
        public void printHtml(String html, String job) {
            runOnUiThread(() -> {
                WebView pv = new WebView(MainActivity.this);
                printView = pv;
                pv.getSettings().setJavaScriptEnabled(false);
                pv.setWebViewClient(new WebViewClient() {
                    @Override
                    public void onPageFinished(WebView view, String url) {
                        PrintManager pm = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                        String name = job == null || job.isEmpty() ? "Dokument" : job;
                        pm.print(name, view.createPrintDocumentAdapter(name),
                                new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build());
                    }
                });
                pv.loadDataWithBaseURL("https://" + HOST + "/", html, "text/html", "utf-8", null);
            });
        }
    }
}
