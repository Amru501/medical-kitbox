package org.smartmedicalkitbox.worker;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;

@CapacitorPlugin(name = "DatabaseWipe")
public class DatabaseWipePlugin extends Plugin {
  private static final String ALLOWED_NAME = "^[A-Za-z0-9_]+SQLite\\.db$";

  @PluginMethod
  public void deleteDatabaseFile(PluginCall call) {
    String name = call.getString("name", "");
    if (name == null || !name.matches(ALLOWED_NAME)) {
      call.reject("invalid_database_name");
      return;
    }
    boolean deleted = getContext().deleteDatabase(name);
    File dbFile = getContext().getDatabasePath(name);
    String[] suffixes = { "-wal", "-shm", "-journal" };
    for (String suffix : suffixes) {
      File sidecar = new File(dbFile.getAbsolutePath() + suffix);
      if (sidecar.exists()) {
        //noinspection ResultOfMethodCallIgnored
        sidecar.delete();
      }
    }
    JSObject result = new JSObject();
    result.put("deleted", deleted || !dbFile.exists());
    call.resolve(result);
  }
}
