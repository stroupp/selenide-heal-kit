package com.example.microui.support;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.time.LocalDateTime;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * Test data for business scenarios: find a row, insert a row, and always remove what was inserted.
 *
 * <p>All database access goes through one {@link Gateway}. Implement it once with the project's
 * existing SQL helper and name the class in heal.config.json ("db.gatewayClass").
 *
 * <p>Rules this class enforces:
 * <ul>
 *   <li>Only databases listed in "db.allowedDatabases" are touched.</li>
 *   <li>{@link #find} runs SELECT only.</li>
 *   <li>{@link #insert} takes the DELETE that undoes it. The DELETE is written to a ledger file
 *       before the INSERT runs, so a crashed run still leaves a record of what to remove.</li>
 *   <li>{@link #cleanup} runs after every scenario and deletes in reverse order.</li>
 * </ul>
 *
 * <p>Errors start with "HEAL-DB" and a class name the healer recognises
 * (veri-bulunamadi, db-hatasi, izin-yok).
 */
public final class TestData {

    /** The project's way to reach the database. One row = column name (upper case) to value. */
    public interface Gateway {
        List<Map<String, String>> query(String database, String schema, String sql);

        int update(String database, String schema, String sql);
    }

    /**
     * Built-in gateway: connects with JDBC, using an alias of the tnsnames.ora file named by
     * HEAL_TNS_FILE and the user in HEAL_DB_USER / HEAL_DB_PASSWORD (heal.env or the environment).
     * A database can have its own user: HEAL_DB_USER_&lt;ALIAS&gt; and HEAL_DB_PASSWORD_&lt;ALIAS&gt;.
     * Used when "db.gatewayClass" is empty. The Oracle JDBC driver must be on the test classpath.
     * The "database" of a source is the alias; unqualified table names resolve to its schema.
     */
    public static final class TnsGateway implements Gateway {
        private final Map<String, java.sql.Connection> connections = new LinkedHashMap<>();

        public TnsGateway() {
            Runtime.getRuntime().addShutdownHook(new Thread(() -> connections.values().forEach(connection -> {
                try {
                    connection.close();
                } catch (java.sql.SQLException ignored) {
                    // the JVM is going down anyway
                }
            })));
        }

        @Override
        public List<Map<String, String>> query(String database, String schema, String sql) {
            try (java.sql.Statement statement = connection(database, schema).createStatement();
                 java.sql.ResultSet result = statement.executeQuery(sql)) {
                java.sql.ResultSetMetaData meta = result.getMetaData();
                List<Map<String, String>> rows = new ArrayList<>();
                while (result.next()) {
                    Map<String, String> row = new LinkedHashMap<>();
                    for (int column = 1; column <= meta.getColumnCount(); column++) {
                        row.put(meta.getColumnLabel(column).toUpperCase(Locale.ROOT), result.getString(column));
                    }
                    rows.add(row);
                }
                return rows;
            } catch (java.sql.SQLException error) {
                throw new IllegalStateException(describe(error), error);
            }
        }

        @Override
        public int update(String database, String schema, String sql) {
            try (java.sql.Statement statement = connection(database, schema).createStatement()) {
                return statement.executeUpdate(sql);
            } catch (java.sql.SQLException error) {
                throw new IllegalStateException(describe(error), error);
            }
        }

        private synchronized java.sql.Connection connection(String database, String schema) throws java.sql.SQLException {
            String alias = database.toUpperCase(Locale.ROOT);
            java.sql.Connection connection = connections.get(alias);
            if (connection == null || connection.isClosed()) {
                String user = firstSet(machine("HEAL_DB_USER_" + alias), machine("HEAL_DB_USER"));
                String password = firstSet(machine("HEAL_DB_PASSWORD_" + alias), machine("HEAL_DB_PASSWORD"));
                if (user.isEmpty() || password.isEmpty()) {
                    throw new IllegalStateException("veritabani kullanicisi ya da sifresi bos (heal.env: HEAL_DB_USER, HEAL_DB_PASSWORD)");
                }
                java.sql.DriverManager.setLoginTimeout(20);
                connection = java.sql.DriverManager.getConnection(url(database), user, password);
                connection.setAutoCommit(true);
                connections.put(alias, connection);
            }
            if (schema != null && schema.matches("[A-Za-z0-9_$#]+")) {
                boolean oracle = !"h2".equalsIgnoreCase(setting("dialect", "oracle"));
                try (java.sql.Statement statement = connection.createStatement()) {
                    statement.execute(oracle ? "ALTER SESSION SET CURRENT_SCHEMA = " + schema : "SET SCHEMA " + schema);
                } catch (java.sql.SQLException ignored) {
                    // the schema may not exist or not be visible; queries with qualified names still work
                }
            }
            return connection;
        }

        /** JDBC address of an alias: HEAL_DB_JDBC_URL with {alias} when given, otherwise the tnsnames.ora entry. */
        static String url(String database) {
            String template = machine("HEAL_DB_JDBC_URL");
            if (!template.isEmpty()) {
                return template.replace("{alias}", database);
            }
            Path file = Path.of(machine("HEAL_TNS_FILE"));
            return "jdbc:oracle:thin:@" + descriptor(Files.isDirectory(file) ? file.resolve("tnsnames.ora") : file, database);
        }

        /** The "(DESCRIPTION=...)" text of an alias in a tnsnames.ora file, without white space. */
        static String descriptor(Path file, String alias) {
            String text;
            try {
                text = Files.readString(file, StandardCharsets.ISO_8859_1).replaceAll("(?m)#.*$", "");
            } catch (IOException error) {
                throw new IllegalStateException("tnsnames.ora okunamadi (heal.env: HEAL_TNS_FILE)");
            }
            int depth = 0;
            int nameStart = 0;
            for (int index = 0; index < text.length(); index++) {
                char current = text.charAt(index);
                if (current == '(') {
                    depth++;
                } else if (current == ')') {
                    depth--;
                    if (depth == 0) {
                        nameStart = index + 1;
                    }
                } else if (current == '=' && depth == 0) {
                    boolean wanted = Arrays.stream(text.substring(nameStart, index).split(","))
                        .map(String::trim).anyMatch(name -> name.equalsIgnoreCase(alias) || name.toUpperCase(Locale.ROOT).startsWith(alias.toUpperCase(Locale.ROOT) + "."));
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
            throw new IllegalStateException("'" + alias + "' tnsnames.ora icinde yok");
        }

        private static String describe(java.sql.SQLException error) {
            String message = String.valueOf(error.getMessage()).split("\\R", 2)[0];
            return message.contains("No suitable driver")
                ? "JDBC surucusu test classpath'inde yok (pom.xml: Oracle icin ojdbc bagimliligi)"
                : message;
        }

        private static String firstSet(String first, String second) {
            return first.isEmpty() ? second : first;
        }
    }

    /** A machine setting: the environment first, then heal.env in the project folder. Empty when not set. */
    static String machine(String key) {
        String value = System.getenv(key);
        if (value != null && !value.isBlank()) {
            return value.trim();
        }
        try {
            Path file = Path.of("heal.env");
            if (Files.exists(file)) {
                for (String line : Files.readAllLines(file, StandardCharsets.UTF_8)) {
                    String clean = line.replace("﻿", "").trim();
                    if (clean.startsWith(key + "=")) {
                        return clean.substring(key.length() + 1).trim();
                    }
                }
            }
        } catch (IOException ignored) {
            // treated as not set
        }
        return "";
    }

    /** Rows inserted by this class that are still in the database, one JSON line each. Never commit or share it. */
    static final Path LEDGER = Path.of("heal-db-defter.jsonl");
    private static final Path CONFIG = Path.of("heal.config.json");
    private static final ThreadLocal<Deque<String[]>> INSERTED = ThreadLocal.withInitial(ArrayDeque::new);
    private static Gateway gateway;

    private TestData() {
    }

    /** Sets the gateway by hand; otherwise "db.gatewayClass" from heal.config.json is used. */
    public static void use(Gateway custom) {
        gateway = custom;
    }

    /** Rows of a SELECT from a named source ("db.sources" in heal.config.json). */
    public static List<Map<String, String>> find(String source, String sql) {
        String[] place = source(source);
        return find(place[0], place[1], sql);
    }

    /** The first row of a SELECT from a named source; fails with a clear message when there is none. */
    public static Map<String, String> findOne(String what, String source, String sql) {
        String[] place = source(source);
        return findOne(what, place[0], place[1], sql);
    }

    /** Inserts a row into a named source and remembers the DELETE that removes it. */
    public static void insert(String source, String insertSql, String deleteSql) {
        String[] place = source(source);
        insert(place[0], place[1], insertSql, deleteSql);
    }

    /** Database and schema of a named source. */
    public static String[] source(String name) {
        String list = setting("sources", "");
        Matcher object = Pattern.compile("\\{[^{}]*\\}").matcher(list);
        while (object.find()) {
            String text = object.group();
            if (field(text, "name").equalsIgnoreCase(name)) {
                return new String[] {field(text, "database"), field(text, "schema")};
            }
        }
        // Short form, as typed in the panel or given with -Dheal.db.sources: name=DATABASE.SCHEMA, ...
        Matcher pair = Pattern.compile("([\\w-]+)\\s*=\\s*([\\w$#]+)\\.([\\w$#]+)").matcher(list);
        while (pair.find()) {
            if (pair.group(1).equalsIgnoreCase(name)) {
                return new String[] {pair.group(2), pair.group(3)};
            }
        }
        throw new IllegalStateException("HEAL-DB izin-yok: '" + name + "' adli veri kaynagi heal.config.json icinde (db.sources) tanimli degil");
    }

    private static String field(String object, String key) {
        Matcher matcher = Pattern.compile("\"" + key + "\"\\s*:\\s*\"([^\"]*)\"").matcher(object);
        return matcher.find() ? matcher.group(1) : "";
    }

    /** Rows of a SELECT. Empty list when nothing matches. */
    public static List<Map<String, String>> find(String database, String schema, String sql) {
        allow(database);
        if (!sql.trim().toUpperCase(Locale.ROOT).matches("(?s)^(SELECT|WITH)\\b.*")) {
            throw new IllegalArgumentException("HEAL-DB izin-yok: find() yalnizca SELECT calistirir");
        }
        try {
            return gateway().query(database, schema, sql);
        } catch (RuntimeException error) {
            throw new IllegalStateException("HEAL-DB db-hatasi: " + firstLine(error), error);
        }
    }

    /** The first row of a SELECT; fails the scenario with a clear message when there is none. */
    public static Map<String, String> findOne(String what, String database, String schema, String sql) {
        List<Map<String, String>> rows = find(database, schema, sql);
        if (rows.isEmpty()) {
            throw new IllegalStateException("HEAL-DB veri-bulunamadi: " + what);
        }
        return rows.get(0);
    }

    /** Inserts a row and remembers the DELETE that removes it. */
    public static void insert(String database, String schema, String insertSql, String deleteSql) {
        allow(database);
        String insert = insertSql.trim().toUpperCase(Locale.ROOT);
        String delete = deleteSql.trim().toUpperCase(Locale.ROOT);
        if (!insert.startsWith("INSERT ")) {
            throw new IllegalArgumentException("HEAL-DB izin-yok: insert() yalnizca INSERT calistirir");
        }
        if (!delete.startsWith("DELETE ") || !delete.contains(" WHERE ")) {
            throw new IllegalArgumentException("HEAL-DB izin-yok: silme komutu DELETE ... WHERE ... olmali");
        }
        String[] entry = {database, schema, deleteSql.trim()};
        ledgerAdd(entry);
        INSERTED.get().push(entry);
        try {
            gateway().update(database, schema, insertSql);
        } catch (RuntimeException error) {
            INSERTED.get().pop();
            ledgerRemove(entry);
            throw new IllegalStateException("HEAL-DB db-hatasi: " + firstLine(error), error);
        }
    }

    /** Deletes everything this scenario inserted, newest first. Called by the kit's After hook. */
    public static void cleanup() {
        Deque<String[]> stack = INSERTED.get();
        while (!stack.isEmpty()) {
            String[] entry = stack.pop();
            try {
                gateway().update(entry[0], entry[1], entry[2]);
                ledgerRemove(entry);
            } catch (RuntimeException error) {
                System.err.println("HEAL-DB temizlik-basarisiz: " + tableOf(entry[2]) + " (" + firstLine(error) + "); kayit defterde kaldi");
            }
        }
    }

    /** Runs the DELETEs left in the ledger by runs that did not finish. Returns how many succeeded. */
    public static int cleanLeftovers() {
        int done = 0;
        List<String[]> entries = ledgerRead();
        for (int i = entries.size() - 1; i >= 0; i--) {
            String[] entry = entries.get(i);
            try {
                allow(entry[0]);
                gateway().update(entry[0], entry[1], entry[2]);
                ledgerRemove(entry);
                done++;
            } catch (RuntimeException error) {
                System.err.println("HEAL-DB temizlik-basarisiz: " + tableOf(entry[2]) + " (" + firstLine(error) + ")");
            }
        }
        return done;
    }

    /**
     * Writes the structure of the given tables (column names, types, keys; no rows) to
     * target/flow/db-schema.json. The dictionary queries follow "db.dialect": oracle (default) or h2.
     */
    public static void writeStructure(String database, String schema, List<String> tables) throws IOException {
        allow(database);
        boolean oracle = !"h2".equalsIgnoreCase(setting("dialect", "oracle"));
        String owner = schema.toUpperCase(Locale.ROOT);
        StringBuilder json = new StringBuilder("{\"database\":" + quote(database) + ",\"schema\":" + quote(schema) + ",\"tables\":{");
        boolean firstTable = true;
        for (String raw : tables) {
            String table = raw.trim().toUpperCase(Locale.ROOT);
            if (!table.matches("[A-Z0-9_$#]+")) {
                throw new IllegalArgumentException("HEAL-DB izin-yok: gecersiz tablo adi");
            }
            String columnsSql = oracle
                ? "SELECT column_name, data_type, data_length, nullable FROM all_tab_columns WHERE owner = '" + owner + "' AND table_name = '" + table + "' ORDER BY column_id"
                : "SELECT column_name, data_type, character_maximum_length AS data_length, is_nullable AS nullable FROM information_schema.columns WHERE table_schema = '" + owner + "' AND table_name = '" + table + "' ORDER BY ordinal_position";
            String keysSql = oracle
                ? "SELECT cc.column_name, c.constraint_type FROM all_constraints c JOIN all_cons_columns cc ON cc.owner = c.owner AND cc.constraint_name = c.constraint_name WHERE c.owner = '" + owner + "' AND c.table_name = '" + table + "' AND c.constraint_type IN ('P', 'R', 'U') ORDER BY c.constraint_type, cc.position"
                : "SELECT kcu.column_name, CASE tc.constraint_type WHEN 'PRIMARY KEY' THEN 'P' WHEN 'FOREIGN KEY' THEN 'R' ELSE 'U' END AS constraint_type FROM information_schema.table_constraints tc JOIN information_schema.key_column_usage kcu ON kcu.constraint_name = tc.constraint_name AND kcu.table_schema = tc.table_schema WHERE tc.table_schema = '" + owner + "' AND tc.table_name = '" + table + "'";
            List<Map<String, String>> columns;
            List<Map<String, String>> keys;
            try {
                columns = gateway().query(database, schema, columnsSql);
                keys = columns.isEmpty() ? List.of() : gateway().query(database, schema, keysSql);
            } catch (RuntimeException error) {
                throw new IllegalStateException("HEAL-DB db-hatasi: " + firstLine(error), error);
            }
            json.append(firstTable ? "" : ",").append(quote(table)).append(":{\"columns\":[");
            firstTable = false;
            for (int i = 0; i < columns.size(); i++) {
                Map<String, String> column = upperKeys(columns.get(i));
                String name = column.get("COLUMN_NAME");
                String key = keys.stream().map(TestData::upperKeys).filter(row -> name.equals(row.get("COLUMN_NAME")))
                    .map(row -> row.get("CONSTRAINT_TYPE")).sorted().collect(Collectors.joining());
                json.append(i == 0 ? "" : ",").append("{\"name\":").append(quote(name))
                    .append(",\"type\":").append(quote(column.get("DATA_TYPE")))
                    .append(",\"length\":").append(quote(String.valueOf(column.get("DATA_LENGTH"))))
                    .append(",\"nullable\":").append(String.valueOf(column.get("NULLABLE")).toUpperCase(Locale.ROOT).startsWith("Y"))
                    .append(",\"key\":").append(quote(key)).append('}');
            }
            json.append("]}");
        }
        json.append("}}");
        Path out = Path.of("target", "flow", "db-schema.json");
        Files.createDirectories(out.getParent());
        Files.writeString(out, json.toString(), StandardCharsets.UTF_8);
    }

    /**
     * Connection check for the kit's tools. Targets: "name=DATABASE.SCHEMA, ...". For each one runs a
     * query that touches no table, then counts the tables visible in the schema, and prints one line.
     * It never throws, so every target is tried.
     */
    public static void checkConnections(String targets) {
        boolean oracle = !"h2".equalsIgnoreCase(setting("dialect", "oracle"));
        Matcher target = Pattern.compile("([\\w-]+)\\s*=\\s*([\\w$#]+)\\.([\\w$#]+)").matcher(targets);
        while (target.find()) {
            String name = target.group(1);
            String database = target.group(2);
            String schema = target.group(3);
            long started = System.currentTimeMillis();
            try {
                allow(database);
                gateway().query(database, schema, oracle ? "SELECT 1 AS OK FROM DUAL" : "SELECT 1 AS OK");
                long millis = System.currentTimeMillis() - started;
                String visible;
                try {
                    String owner = schema.toUpperCase(Locale.ROOT);
                    List<Map<String, String>> rows = gateway().query(database, schema, oracle
                        ? "SELECT COUNT(*) AS N FROM all_tables WHERE owner = '" + owner + "'"
                        : "SELECT COUNT(*) AS N FROM information_schema.tables WHERE table_schema = '" + owner + "'");
                    visible = rows.isEmpty() ? "?" : String.valueOf(upperKeys(rows.get(0)).get("N"));
                } catch (RuntimeException error) {
                    visible = "?";
                }
                System.out.println("HEAL-DB baglanti " + name + ": tamam " + millis + " ms, tablo " + visible);
            } catch (RuntimeException error) {
                String message = String.valueOf(error.getMessage());
                System.out.println("HEAL-DB baglanti " + name + ": hata "
                    + (message.startsWith("HEAL-DB ") ? message.substring(8) : "db-hatasi: " + firstLine(error)));
            }
        }
    }

    // ---------- internals ----------

    private static Gateway gateway() {
        if (gateway == null) {
            String name = setting("gatewayClass", "");
            if (name.isEmpty()) {
                // No project gateway: connect directly, with the aliases of the tnsnames.ora named in heal.env.
                if (machine("HEAL_TNS_FILE").isEmpty() && machine("HEAL_DB_JDBC_URL").isEmpty()) {
                    throw new IllegalStateException("HEAL-DB db-hatasi: baglanti tanimli degil (heal.env icinde HEAL_TNS_FILE ya da heal.config.json icinde db.gatewayClass)");
                }
                gateway = new TnsGateway();
                return gateway;
            }
            try {
                gateway = (Gateway) Class.forName(name).getDeclaredConstructor().newInstance();
            } catch (ReflectiveOperationException error) {
                throw new IllegalStateException("HEAL-DB db-hatasi: gateway sinifi yuklenemedi (" + error.getClass().getSimpleName() + ")", error);
            }
        }
        return gateway;
    }

    private static void allow(String database) {
        List<String> allowed = Arrays.stream(setting("allowedDatabases", "").split(","))
            .map(value -> value.replace("\"", "").trim()).filter(value -> !value.isEmpty()).collect(Collectors.toList());
        if (allowed.stream().noneMatch(value -> value.equalsIgnoreCase(database))) {
            throw new IllegalStateException("HEAL-DB izin-yok: bu veritabani db.allowedDatabases listesinde degil");
        }
    }

    /** A value of the "db" section of heal.config.json (a string, or the inside of a list); -Dheal.db.<key> overrides it. */
    private static String setting(String key, String fallback) {
        String override = System.getProperty("heal.db." + key);
        if (override != null && !override.isBlank()) {
            return override;
        }
        try {
            if (Files.exists(CONFIG)) {
                String text = Files.readString(CONFIG);
                int db = text.indexOf("\"db\"");
                if (db >= 0) {
                    Matcher matcher = Pattern.compile("\"" + key + "\"\\s*:\\s*(?:\"([^\"]*)\"|\\[([^\\]]*)\\])").matcher(text.substring(db));
                    if (matcher.find()) {
                        return matcher.group(1) != null ? matcher.group(1) : matcher.group(2);
                    }
                }
            }
        } catch (IOException ignored) {
            // fall through to the default
        }
        return fallback;
    }

    private static Map<String, String> upperKeys(Map<String, String> row) {
        Map<String, String> copy = new LinkedHashMap<>();
        row.forEach((key, value) -> copy.put(key.toUpperCase(Locale.ROOT), value));
        return copy;
    }

    private static String tableOf(String deleteSql) {
        Matcher matcher = Pattern.compile("(?i)DELETE\\s+FROM\\s+([\\w.$#]+)").matcher(deleteSql);
        return matcher.find() ? matcher.group(1) : "?";
    }

    private static String firstLine(Throwable error) {
        String message = String.valueOf(error.getMessage());
        return error.getClass().getSimpleName() + ": " + message.split("\\R", 2)[0];
    }

    private static String quote(String value) {
        return "\"" + String.valueOf(value).replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", " ").replace("\r", " ") + "\"";
    }

    private static String line(String[] entry) {
        return "{\"db\":" + quote(entry[0]) + ",\"schema\":" + quote(entry[1]) + ",\"table\":" + quote(tableOf(entry[2])) + ",\"sql\":" + quote(entry[2]) + "}";
    }

    private static synchronized void ledgerAdd(String[] entry) {
        try {
            Files.writeString(LEDGER, "{\"t\":" + quote(LocalDateTime.now().toString()) + "," + line(entry).substring(1) + System.lineSeparator(),
                StandardCharsets.UTF_8, StandardOpenOption.CREATE, StandardOpenOption.APPEND);
        } catch (IOException error) {
            throw new IllegalStateException("HEAL-DB db-hatasi: defter yazilamadi, kayit eklenmedi", error);
        }
    }

    private static synchronized void ledgerRemove(String[] entry) {
        try {
            if (!Files.exists(LEDGER)) {
                return;
            }
            String tail = line(entry).substring(1);
            List<String> lines = new ArrayList<>(Files.readAllLines(LEDGER, StandardCharsets.UTF_8));
            for (int i = lines.size() - 1; i >= 0; i--) {
                if (lines.get(i).endsWith(tail)) {
                    lines.remove(i);
                    break;
                }
            }
            Files.write(LEDGER, lines, StandardCharsets.UTF_8);
        } catch (IOException error) {
            System.err.println("HEAL-DB defter guncellenemedi: " + error.getMessage());
        }
    }

    private static synchronized List<String[]> ledgerRead() {
        List<String[]> entries = new ArrayList<>();
        try {
            if (Files.exists(LEDGER)) {
                Pattern pattern = Pattern.compile("\"db\":\"((?:[^\"\\\\]|\\\\.)*)\",\"schema\":\"((?:[^\"\\\\]|\\\\.)*)\",\"table\":\"(?:[^\"\\\\]|\\\\.)*\",\"sql\":\"((?:[^\"\\\\]|\\\\.)*)\"}$");
                for (String text : Files.readAllLines(LEDGER, StandardCharsets.UTF_8)) {
                    Matcher matcher = pattern.matcher(text.trim());
                    if (matcher.find()) {
                        entries.add(new String[] {unquote(matcher.group(1)), unquote(matcher.group(2)), unquote(matcher.group(3))});
                    }
                }
            }
        } catch (IOException error) {
            System.err.println("HEAL-DB defter okunamadi: " + error.getMessage());
        }
        return entries;
    }

    private static String unquote(String value) {
        return value.replace("\\\"", "\"").replace("\\\\", "\\");
    }
}
