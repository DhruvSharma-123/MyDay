package app.myday.reminders;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.IOException;
import java.io.FileNotFoundException;

// Only a temporary JPEG explicitly granted to the camera can be accessed.
public final class CaptureProvider extends ContentProvider {
    public static Uri create(Context context) throws IOException {
        File file = File.createTempFile("capture-", ".jpg", context.getCacheDir());
        return Uri.parse("content://app.myday.reminders.capture/" + file.getName());
    }

    @Override public boolean onCreate() { return true; }

    private File file(Uri uri) {
        String name = uri.getLastPathSegment();
        if (name == null || !name.matches("capture-[A-Za-z0-9_-]+\\.jpg") || uri.getPathSegments().size() != 1)
            throw new SecurityException("Not a camera document");
        return new File(getContext().getCacheDir(), name);
    }

    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        File f = file(uri);
        if (!f.isFile()) throw new FileNotFoundException();
        int flags = mode.contains("w") ? ParcelFileDescriptor.MODE_READ_WRITE | ParcelFileDescriptor.MODE_TRUNCATE
                                       : ParcelFileDescriptor.MODE_READ_ONLY;
        return ParcelFileDescriptor.open(f, flags);
    }
    @Override public Cursor query(Uri uri, String[] fields, String selection, String[] args, String sort) {
        File f = file(uri);
        if (fields == null) fields = new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
        MatrixCursor cursor = new MatrixCursor(fields);
        MatrixCursor.RowBuilder row = cursor.newRow();
        for (String field : fields) row.add(OpenableColumns.SIZE.equals(field) ? (Object)f.length() :
            OpenableColumns.DISPLAY_NAME.equals(field) ? f.getName() : null);
        return cursor;
    }
    @Override public String getType(Uri uri) { return "image/jpeg"; }
    @Override public Uri insert(Uri uri, ContentValues values) { throw new UnsupportedOperationException(); }
    @Override public int delete(Uri uri, String selection, String[] args) { return 0; }
    @Override public int update(Uri uri, ContentValues values, String selection, String[] args) { return 0; }
}
