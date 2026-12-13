package pl.monter.podlogi;

import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.Context;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;

import org.json.JSONObject;

import java.util.HashSet;
import java.util.Set;
import java.util.UUID;

/**
 * Dalmierz laserowy przez Bluetooth Low Energy.
 * Obsługa: Leica DISTO (usługa 3ab10100…) i Bosch GLM/PLR (usługa 02a6c0d0…).
 * Surowe ramki trafiają do JavaScriptu (measure.js), który zamienia je na centymetry.
 */
@SuppressLint("MissingPermission") // uprawnienia sprawdza MainActivity przed każdym wywołaniem
class RangeFinder {
    interface Sink { void send(String type, JSONObject data); }

    static final UUID LEICA_SVC = UUID.fromString("3ab10100-f831-4395-b29d-570977d5bf94");
    static final UUID LEICA_CHR = UUID.fromString("3ab10101-f831-4395-b29d-570977d5bf94");
    static final UUID BOSCH_SVC = UUID.fromString("02a6c0d0-0451-4000-b000-fb3210111989");
    static final UUID BOSCH_CHR = UUID.fromString("02a6c0d1-0451-4000-b000-fb3210111989");
    static final UUID CCCD = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb");
    static final byte[] BOSCH_AUTOSYNC = {(byte) 0xC0, 0x55, 0x02, 0x01, 0x00, 0x1A};

    private final Context ctx;
    private final Sink sink;
    private final Handler main = new Handler(Looper.getMainLooper());
    private BluetoothLeScanner scanner;
    private ScanCallback scanCb;
    private final Set<String> seen = new HashSet<>();
    private BluetoothGatt gatt;
    private String profile = "";
    private String devName = "";
    private String devAddr = "";
    private boolean userClosed = false;

    RangeFinder(Context ctx, Sink sink) {
        this.ctx = ctx.getApplicationContext();
        this.sink = sink;
    }

    BluetoothAdapter adapter() {
        BluetoothManager m = (BluetoothManager) ctx.getSystemService(Context.BLUETOOTH_SERVICE);
        return m == null ? null : m.getAdapter();
    }

    private void state(String st, boolean lost) {
        try {
            JSONObject o = new JSONObject();
            o.put("state", st);
            o.put("name", devName);
            o.put("addr", devAddr);
            o.put("profile", profile);
            if (lost) o.put("lost", true);
            sink.send("state", o);
        } catch (Exception ignored) { }
    }

    private void error(String msg) {
        try { sink.send("error", new JSONObject().put("msg", msg)); } catch (Exception ignored) { }
    }

    // ---------- wyszukiwanie ----------
    void scan() {
        BluetoothAdapter a = adapter();
        if (a == null) { error("Ten telefon nie ma Bluetooth"); return; }
        if (!a.isEnabled()) { error("Włącz Bluetooth w telefonie i spróbuj ponownie"); return; }
        stopScan();
        scanner = a.getBluetoothLeScanner();
        if (scanner == null) { error("Bluetooth niedostępny"); return; }
        seen.clear();
        scanCb = new ScanCallback() {
            @Override
            public void onScanResult(int type, ScanResult r) {
                BluetoothDevice d = r.getDevice();
                String name = r.getScanRecord() != null && r.getScanRecord().getDeviceName() != null ? r.getScanRecord().getDeviceName() : d.getName();
                if (name == null || name.trim().isEmpty() || !seen.add(d.getAddress())) return;
                try {
                    JSONObject o = new JSONObject();
                    o.put("addr", d.getAddress());
                    o.put("name", name.trim());
                    o.put("rssi", r.getRssi());
                    sink.send("device", o);
                } catch (Exception ignored) { }
            }

            @Override
            public void onScanFailed(int code) {
                error("Nie udało się wyszukać urządzeń (kod " + code + ")");
            }
        };
        ScanSettings st = new ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build();
        try {
            scanner.startScan(null, st, scanCb);
        } catch (Exception e) {
            error("Brak zgody na Bluetooth");
            return;
        }
        state("scanning", false);
        main.postDelayed(() -> { if (scanCb != null) { stopScan(); if (gatt == null) state("off", false); } }, 12000);
    }

    void stopScan() {
        if (scanner != null && scanCb != null) {
            try { scanner.stopScan(scanCb); } catch (Exception ignored) { }
        }
        scanCb = null;
    }

    // ---------- połączenie ----------
    void connect(String addr) {
        stopScan();
        BluetoothAdapter a = adapter();
        if (a == null || !a.isEnabled()) { error("Włącz Bluetooth w telefonie i spróbuj ponownie"); return; }
        if (!BluetoothAdapter.checkBluetoothAddress(addr)) { error("Nieprawidłowy adres urządzenia"); return; }
        close();
        userClosed = false;
        BluetoothDevice d = a.getRemoteDevice(addr);
        devAddr = addr;
        if (d.getName() != null) devName = d.getName();
        profile = "";
        state("connecting", false);
        gatt = d.connectGatt(ctx, false, cb, BluetoothDevice.TRANSPORT_LE);
        final BluetoothGatt mine = gatt;
        // brak odpowiedzi w 15 s = dalmierz wyłączony / poza zasięgiem
        main.postDelayed(() -> {
            if (gatt != null && gatt == mine && profile.isEmpty()) { close(); error("Dalmierz nie odpowiada – włącz w nim Bluetooth i podejdź bliżej"); state("off", false); }
        }, 15000);
    }

    void disconnect() {
        userClosed = true;
        close();
        state("off", false);
    }

    private void close() {
        if (gatt != null) {
            try { gatt.disconnect(); gatt.close(); } catch (Exception ignored) { }
        }
        gatt = null;
    }

    @SuppressWarnings("deprecation")
    private void enableNotify(BluetoothGatt g, BluetoothGattCharacteristic c) {
        g.setCharacteristicNotification(c, true);
        BluetoothGattDescriptor d = c.getDescriptor(CCCD);
        if (d == null) { afterNotify(g, c); return; }
        boolean indicate = (c.getProperties() & BluetoothGattCharacteristic.PROPERTY_INDICATE) != 0;
        byte[] v = indicate ? BluetoothGattDescriptor.ENABLE_INDICATION_VALUE : BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE;
        if (Build.VERSION.SDK_INT >= 33) g.writeDescriptor(d, v);
        else { d.setValue(v); g.writeDescriptor(d); }
    }

    @SuppressWarnings("deprecation")
    private void afterNotify(BluetoothGatt g, BluetoothGattCharacteristic c) {
        if ("bosch".equals(profile)) {
            // tryb „autosync”: każdy pomiar z dalmierza jest wysyłany do telefonu
            if (Build.VERSION.SDK_INT >= 33) g.writeCharacteristic(c, BOSCH_AUTOSYNC, BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT);
            else { c.setValue(BOSCH_AUTOSYNC); c.setWriteType(BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT); g.writeCharacteristic(c); }
        }
        main.post(() -> state("connected", false));
    }

    private void data(BluetoothGattCharacteristic c, byte[] v) {
        if (v == null || v.length == 0) return;
        StringBuilder sb = new StringBuilder();
        for (byte b : v) sb.append(String.format("%02x", b));
        try {
            JSONObject o = new JSONObject();
            o.put("profile", profile);
            o.put("hex", sb.toString());
            sink.send("data", o);
        } catch (Exception ignored) { }
    }

    private final BluetoothGattCallback cb = new BluetoothGattCallback() {
        @Override
        public void onConnectionStateChange(BluetoothGatt g, int status, int newState) {
            if (g != gatt) return;
            if (newState == BluetoothProfile.STATE_CONNECTED) {
                if (g.getDevice().getName() != null) devName = g.getDevice().getName();
                g.discoverServices();
            } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
                boolean was = !profile.isEmpty();
                main.post(() -> {
                    close();
                    if (!userClosed) {
                        if (!was) error("Nie udało się połączyć z dalmierzem");
                        state("off", was);
                    }
                });
            }
        }

        @Override
        public void onServicesDiscovered(BluetoothGatt g, int status) {
            BluetoothGattService s;
            BluetoothGattCharacteristic c = null;
            if ((s = g.getService(LEICA_SVC)) != null && (c = s.getCharacteristic(LEICA_CHR)) != null) profile = "leica";
            else if ((s = g.getService(BOSCH_SVC)) != null && (c = s.getCharacteristic(BOSCH_CHR)) != null) profile = "bosch";
            // lista usług urządzenia – do podglądu diagnostycznego (inne modele dalmierzy)
            try {
                org.json.JSONArray list = new org.json.JSONArray();
                for (BluetoothGattService sv : g.getServices()) list.put(sv.getUuid().toString());
                sink.send("services", new JSONObject().put("list", list).put("name", devName));
            } catch (Exception ignored) { }
            if (c == null) {
                main.post(() -> {
                    userClosed = true;
                    close();
                    error("To urządzenie nie wysyła pomiarów – obsługiwane są Leica DISTO i Bosch GLM/PLR z Bluetooth. Inne dalmierze: tryb klawiatury.");
                    state("off", false);
                });
                return;
            }
            enableNotify(g, c);
        }

        @Override
        public void onDescriptorWrite(BluetoothGatt g, BluetoothGattDescriptor d, int status) {
            afterNotify(g, d.getCharacteristic());
        }

        @Override
        @SuppressWarnings("deprecation")
        public void onCharacteristicChanged(BluetoothGatt g, BluetoothGattCharacteristic c) {
            if (Build.VERSION.SDK_INT >= 33) return; // nowsze Androidy: wersja z wartością poniżej
            data(c, c.getValue());
        }

        @Override
        public void onCharacteristicChanged(BluetoothGatt g, BluetoothGattCharacteristic c, byte[] value) {
            data(c, value);
        }
    };
}
