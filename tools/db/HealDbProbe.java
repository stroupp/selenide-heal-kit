import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.sql.SQLException;
import java.sql.Statement;
import java.sql.Types;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Read-only database probe of the kit. Run by tools/db.mjs as a single source file
 * (java -cp driver.jar tools/db/HealDbProbe.java ...); nothing is added to the test project.
 *
 * <p>It can do three things and nothing else:
 * <pre>
 *   check  name=DATABASE.SCHEMA,...            does each one answer, how fast, how many tables are visible
 *   schema DATABASE SCHEMA TABLE1,TABLE2       column names, types and keys of the given tables
 *   rows   DATABASE SCHEMA TABLE N [COLUMN VALUE]  the first N rows of one table (at most 500), optionally
 *                                              those where one column equals one value
 * </pre>
 * It takes names only, never SQL. check and schema read the data dictionary; rows reads table rows and is
 * run by tools/db.mjs only when the user switched it on (db.readRows). The rows go to the kit, which shows
 * the assistant a profile with personal data cut out, or hands them to the local model.
 * The connection is opened read-only.
 *
 * <p>Settings come from the environment (tools/db.mjs loads heal.env): HEAL_TNS_FILE, HEAL_DB_USER,
 * HEAL_DB_PASSWORD (or HEAL_DB_USER_&lt;ALIAS&gt;, HEAL_DB_PASSWORD_&lt;ALIAS&gt;), HEAL_DB_ALLOWED
 * (comma separated database names), HEAL_DB_DIALECT (oracle or h2), HEAL_DB_JDBC_URL (optional
 * address with {alias}, instead of the tnsnames.ora entry).
 */
public class HealDbProbe {

    private static final Pattern NAME = Pattern.compile("[A-Za-z0-9_$#]+");
    private static final boolean ORACLE = !"h2".equalsIgnoreCase(env("HEAL_DB_DIALECT"));

    public static void main(String[] args) {
        if (args.length == 2 && args[0].equals("check")) {
            check(args[1]);
        } else if (args.length == 4 && args[0].equals("schema")) {
            schema(args[1], args[2], args[3]);
        } else if ((args.length == 5 || args.length == 7) && args[0].equals("rows")) {
            rows(args[1], args[2], args[3], args[4], args.length == 7 ? args[5] : null, args.length == 7 ? args[6] : null);
        } else {
            System.out.println("HEAL-DB hata: kullanim: check <ad=VERITABANI.SEMA,...> | schema <veritabani> <sema> <T1,T2> | rows <veritabani> <sema> <tablo> <adet> [<kolon> <deger>]");
            System.exit(2);
        }
    }

    private static void check(String targets) {
        Matcher target = Pattern.compile("([\\w-]+)\\s*=\\s*([\\w$#]+)\\.([\\w$#]+)").matcher(targets);
        while (target.find()) {
            String name = target.group(1);
            String schema = target.group(3).toUpperCase(Locale.ROOT);
            long started = System.currentTimeMillis();
            try (Connection connection = open(target.group(2))) {
                query(connection, ORACLE ? "SELECT 1 AS OK FROM DUAL" : "SELECT 1 AS OK");
                long millis = System.currentTimeMillis() - started;
                String visible;
                try {
                    List<Map<String, String>> rows = query(connection, ORACLE
                        ? "SELECT COUNT(*) AS N FROM all_tables WHERE owner = '" + schema + "'"
                        : "SELECT COUNT(*) AS N FROM information_schema.tables WHERE table_schema = '" + schema + "'");
                    visible = rows.isEmpty() ? "?" : rows.get(0).get("N");
                } catch (SQLException error) {
                    visible = "?";
                }
                System.out.println("HEAL-DB baglanti " + name + ": tamam " + millis + " ms, tablo " + visible);
            } catch (Exception error) {
                System.out.println("HEAL-DB baglanti " + name + ": hata " + describe(error));
            }
        }
    }

    private static void schema(String database, String schema, String tableList) {
        String owner = schema.toUpperCase(Locale.ROOT);
        StringBuilder json = new StringBuilder("{\"tables\":{");
        try (Connection connection = open(database)) {
            if (!NAME.matcher(owner).matches()) {
                throw new IllegalStateException("izin-yok: gecersiz sema adi");
            }
            boolean firstTable = true;
            for (String raw : tableList.split(",")) {
                String table = raw.trim().toUpperCase(Locale.ROOT);
                if (!NAME.matcher(table).matches()) {
                    throw new IllegalStateException("izin-yok: gecersiz tablo adi");
                }
                List<Map<String, String>> columns = query(connection, ORACLE
                    ? "SELECT column_name, data_type, data_length, nullable FROM all_tab_columns WHERE owner = '" + owner + "' AND table_name = '" + table + "' ORDER BY column_id"
                    : "SELECT column_name, data_type, character_maximum_length AS data_length, is_nullable AS nullable FROM information_schema.columns WHERE table_schema = '" + owner + "' AND table_name = '" + table + "' ORDER BY ordinal_position");
                List<Map<String, String>> keys = columns.isEmpty() ? List.of() : query(connection, ORACLE
                    ? "SELECT cc.column_name, c.constraint_type FROM all_constraints c JOIN all_cons_columns cc ON cc.owner = c.owner AND cc.constraint_name = c.constraint_name WHERE c.owner = '" + owner + "' AND c.table_name = '" + table + "' AND c.constraint_type IN ('P', 'R', 'U') ORDER BY c.constraint_type, cc.position"
                    : "SELECT kcu.column_name, CASE tc.constraint_type WHEN 'PRIMARY KEY' THEN 'P' WHEN 'FOREIGN KEY' THEN 'R' ELSE 'U' END AS constraint_type FROM information_schema.table_constraints tc JOIN information_schema.key_column_usage kcu ON kcu.constraint_name = tc.constraint_name AND kcu.table_schema = tc.table_schema WHERE tc.table_schema = '" + owner + "' AND tc.table_name = '" + table + "'");
                json.append(firstTable ? "" : ",").append(quote(table)).append(":{\"columns\":[");
                firstTable = false;
                for (int i = 0; i < columns.size(); i++) {
                    Map<String, String> column = columns.get(i);
                    String name = column.get("COLUMN_NAME");
                    StringBuilder key = new StringBuilder();
                    keys.stream().filter(row -> name.equals(row.get("COLUMN_NAME"))).map(row -> row.get("CONSTRAINT_TYPE")).sorted().forEach(key::append);
                    json.append(i == 0 ? "" : ",").append("{\"name\":").append(quote(name))
                        .append(",\"type\":").append(quote(column.get("DATA_TYPE")))
                        .append(",\"length\":").append(quote(String.valueOf(column.get("DATA_LENGTH"))))
                        .append(",\"nullable\":").append(String.valueOf(column.get("NULLABLE")).toUpperCase(Locale.ROOT).startsWith("Y"))
                        .append(",\"key\":").append(quote(key.toString())).append('}');
                }
                json.append("]}");
            }
        } catch (Exception error) {
            System.out.println("HEAL-DB hata: " + describe(error));
            System.exit(1);
        }
        System.out.println("HEAL-DB yapi " + json.append("}}"));
    }

    /**
     * The first rows of one table, optionally those where one column equals one value. The statement is
     * built here from checked names; the value is bound, never pasted. Large objects are left out.
     */
    private static void rows(String database, String schema, String tableName, String limitText, String column, String value) {
        String owner = schema.toUpperCase(Locale.ROOT);
        String table = tableName.toUpperCase(Locale.ROOT);
        StringBuilder json = new StringBuilder("{\"columns\":[");
        try (Connection connection = open(database)) {
            if (!NAME.matcher(owner).matches() || !NAME.matcher(table).matches() || (column != null && !NAME.matcher(column).matches())) {
                throw new IllegalStateException("izin-yok: gecersiz sema, tablo ya da kolon adi");
            }
            int limit = Math.max(1, Math.min(500, Integer.parseInt(limitText)));
            String filter = column == null ? "" : column.toUpperCase(Locale.ROOT) + " = ?";
            String sql = "SELECT * FROM " + owner + "." + table + (ORACLE
                ? " WHERE " + (filter.isEmpty() ? "" : filter + " AND ") + "ROWNUM <= " + limit
                : (filter.isEmpty() ? "" : " WHERE " + filter) + " LIMIT " + limit);
            try (PreparedStatement statement = connection.prepareStatement(sql)) {
                statement.setQueryTimeout(60);
                statement.setMaxRows(limit);
                if (column != null) {
                    statement.setString(1, value);
                }
                try (ResultSet result = statement.executeQuery()) {
                    ResultSetMetaData meta = result.getMetaData();
                    List<Integer> kept = new ArrayList<>();
                    for (int index = 1; index <= meta.getColumnCount(); index++) {
                        int type = meta.getColumnType(index);
                        boolean large = type == Types.BLOB || type == Types.CLOB || type == Types.NCLOB || type == Types.BINARY || type == Types.VARBINARY
                            || type == Types.LONGVARBINARY || type == Types.LONGVARCHAR || type == Types.LONGNVARCHAR || type == Types.SQLXML
                            || type == Types.STRUCT || type == Types.ARRAY || type == Types.OTHER || type == Types.JAVA_OBJECT || type == Types.REF_CURSOR;
                        if (!large) {
                            json.append(kept.isEmpty() ? "" : ",").append(quote(meta.getColumnLabel(index).toUpperCase(Locale.ROOT)));
                            kept.add(index);
                        }
                    }
                    json.append("],\"rows\":[");
                    boolean firstRow = true;
                    while (result.next()) {
                        json.append(firstRow ? "[" : ",[");
                        firstRow = false;
                        for (int position = 0; position < kept.size(); position++) {
                            int index = kept.get(position);
                            String text = result.getString(index);
                            int type = meta.getColumnType(index);
                            boolean number = type == Types.NUMERIC || type == Types.DECIMAL || type == Types.INTEGER || type == Types.BIGINT
                                || type == Types.SMALLINT || type == Types.TINYINT || type == Types.FLOAT || type == Types.DOUBLE || type == Types.REAL;
                            json.append(position == 0 ? "" : ",");
                            if (text == null) {
                                json.append("null");
                            } else if (number && text.matches("-?\\d{1,15}(\\.\\d+)?")) {
                                json.append(text);
                            } else {
                                json.append(quote(text.length() > 200 ? text.substring(0, 200) : text));
                            }
                        }
                        json.append(']');
                    }
                }
            }
        } catch (Exception error) {
            System.out.println("HEAL-DB hata: " + describe(error));
            System.exit(1);
        }
        System.out.println("HEAL-DB satirlar " + json.append("]}"));
    }

    private static Connection open(String database) throws SQLException {
        if (!NAME.matcher(database).matches()) {
            throw new IllegalStateException("izin-yok: gecersiz veritabani adi");
        }
        boolean allowed = Arrays.stream(env("HEAL_DB_ALLOWED").split(",")).map(String::trim).anyMatch(name -> name.equalsIgnoreCase(database));
        if (!allowed) {
            throw new IllegalStateException("izin-yok: bu veritabani db.allowedDatabases listesinde degil");
        }
        String alias = database.toUpperCase(Locale.ROOT);
        String user = env("HEAL_DB_USER_" + alias).isEmpty() ? env("HEAL_DB_USER") : env("HEAL_DB_USER_" + alias);
        String password = env("HEAL_DB_PASSWORD_" + alias).isEmpty() ? env("HEAL_DB_PASSWORD") : env("HEAL_DB_PASSWORD_" + alias);
        if (user.isEmpty() || password.isEmpty()) {
            throw new IllegalStateException("db-hatasi: veritabani kullanicisi ya da sifresi bos (panel: Veritabani kullanicisi, Veritabani sifresi)");
        }
        String template = env("HEAL_DB_JDBC_URL");
        String url = template.isEmpty() ? "jdbc:oracle:thin:@" + descriptor(Path.of(env("HEAL_TNS_FILE")), database) : template.replace("{alias}", database);
        DriverManager.setLoginTimeout(20);
        Connection connection = DriverManager.getConnection(url, user, password);
        connection.setReadOnly(true);
        return connection;
    }

    private static List<Map<String, String>> query(Connection connection, String sql) throws SQLException {
        try (Statement statement = connection.createStatement(); ResultSet result = statement.executeQuery(sql)) {
            List<Map<String, String>> rows = new ArrayList<>();
            int count = result.getMetaData().getColumnCount();
            while (result.next()) {
                Map<String, String> row = new LinkedHashMap<>();
                for (int column = 1; column <= count; column++) {
                    row.put(result.getMetaData().getColumnLabel(column).toUpperCase(Locale.ROOT), result.getString(column));
                }
                rows.add(row);
            }
            return rows;
        }
    }

    /** The "(DESCRIPTION=...)" text of an alias in a tnsnames.ora file, without white space. */
    private static String descriptor(Path file, String alias) {
        String text;
        try {
            text = Files.readString(file, StandardCharsets.ISO_8859_1).replaceAll("(?m)#.*$", "");
        } catch (IOException | RuntimeException error) {
            throw new IllegalStateException("db-hatasi: tnsnames.ora okunamadi (panel: tnsnames.ora dosyasi)");
        }
        int depth = 0;
        int nameStart = 0;
        for (int index = 0; index < text.length(); index++) {
            char current = text.charAt(index);
            if (current == '(') {
                depth++;
            } else if (current == ')') {
                if (--depth == 0) {
                    nameStart = index + 1;
                }
            } else if (current == '=' && depth == 0) {
                boolean wanted = Arrays.stream(text.substring(nameStart, index).split(",")).map(String::trim)
                    .anyMatch(name -> name.equalsIgnoreCase(alias) || name.toUpperCase(Locale.ROOT).startsWith(alias.toUpperCase(Locale.ROOT) + "."));
                int open = text.indexOf('(', index);
                if (wanted && open >= 0) {
                    int level = 0;
                    for (int end = open; end < text.length(); end++) {
                        if (text.charAt(end) == '(') {
                            level++;
                        } else if (text.charAt(end) == ')' && --level == 0) {
                            return text.substring(open, end + 1).replaceAll("\\s+", "");
                        }
                    }
                }
            }
        }
        throw new IllegalStateException("db-hatasi: '" + alias + "' tnsnames.ora icinde yok");
    }

    private static String describe(Exception error) {
        String message = String.valueOf(error.getMessage()).split("\\R", 2)[0];
        if (message.contains("No suitable driver")) {
            return "db-hatasi: JDBC surucusu bulunamadi (panel: JDBC surucusu .jar)";
        }
        return message.matches("^(izin-yok|db-hatasi): .*") ? message : "db-hatasi: " + message;
    }

    private static String env(String key) {
        String value = System.getenv(key);
        return value == null ? "" : value.trim();
    }

    private static String quote(String value) {
        return "\"" + String.valueOf(value).replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", " ").replace("\r", " ") + "\"";
    }
}
