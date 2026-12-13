package pl.monter.podlogi;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import android.webkit.MimeTypeMap;

import java.io.File;
import java.io.FileNotFoundException;
import java.util.List;

/**
 * Minimalny dostawca plików (zamiast FileProvider z AndroidX):
 *  content://pl.monter.podlogi.share/<plik>        – pliki do udostępnienia (tylko odczyt)
 *  content://pl.monter.podlogi.share/camera/<plik> – zdjęcie z aparatu (aparat zapisuje, aplikacja czyta)
 *  content://pl.monter.podlogi.share/update/<plik> – pobrana aktualizacja APK dla instalatora (tylko odczyt)
 */
public class ShareProvider extends ContentProvider {
    public static final String AUTHORITY = BuildConfig.APPLICATION_ID + ".share";

    private File fileFor(Uri uri, boolean mustExist) throws FileNotFoundException {
        List<String> seg = uri.getPathSegments();
        if (seg == null || seg.isEmpty()) throw new FileNotFoundException();
        String dirName = seg.size() == 2 && ("camera".equals(seg.get(0)) || "update".equals(seg.get(0))) ? seg.get(0) : "share";
        if (seg.size() == 2 && "share".equals(dirName)) throw new FileNotFoundException();
        String name = seg.get(seg.size() - 1);
        if (seg.size() > 2 || name.contains("/") || name.contains("..")) throw new FileNotFoundException();
        File f = new File(new File(getContext().getCacheDir(), dirName), name);
        if (mustExist && !f.exists()) throw new FileNotFoundException(name);
        return f;
    }

    private static boolean isCamera(Uri uri) {
        List<String> seg = uri.getPathSegments();
        return seg != null && seg.size() == 2 && "camera".equals(seg.get(0));
    }

    @Override
    public boolean onCreate() { return true; }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        boolean write = mode != null && (mode.contains("w") || mode.contains("a"));
        if (write && !isCamera(uri)) throw new FileNotFoundException("read only");
        File f = fileFor(uri, !write);
        int m = write ? ParcelFileDescriptor.parseMode(mode) : ParcelFileDescriptor.MODE_READ_ONLY;
        if (write) {
            //noinspection ResultOfMethodCallIgnored
            f.getParentFile().mkdirs();
            m |= ParcelFileDescriptor.MODE_CREATE;
        }
        return ParcelFileDescriptor.open(f, m);
    }

    @Override
    public String getType(Uri uri) {
        String ext = MimeTypeMap.getFileExtensionFromUrl(uri.toString());
        String t = ext == null ? null : MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext.toLowerCase());
        return t != null ? t : "application/octet-stream";
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] args, String sort) {
        try {
            File f = fileFor(uri, true);
            MatrixCursor c = new MatrixCursor(new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE});
            c.addRow(new Object[]{f.getName(), f.length()});
            return c;
        } catch (FileNotFoundException e) {
            return null;
        }
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) { return null; }

    @Override
    public int delete(Uri uri, String s, String[] a) { return 0; }

    @Override
    public int update(Uri uri, ContentValues v, String s, String[] a) { return 0; }
}
