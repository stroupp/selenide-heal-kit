package com.example.microui.support;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Testbed only: an in-memory database standing in for the real one. In a real project this class
 * is replaced by one that calls the project's own SQL helper.
 */
public class DemoGateway implements TestData.Gateway {

    private static final String URL = "jdbc:h2:mem:demo;DB_CLOSE_DELAY=-1";

    static {
        try (Connection connection = DriverManager.getConnection(URL); Statement statement = connection.createStatement()) {
            statement.execute("CREATE SCHEMA IF NOT EXISTS CRM");
            statement.execute("CREATE TABLE IF NOT EXISTS CRM.CUSTOMER (ID INT PRIMARY KEY, FULL_NAME VARCHAR(80) NOT NULL, SEGMENT VARCHAR(20))");
            statement.execute("CREATE TABLE IF NOT EXISTS CRM.CARD_LIMIT (ID INT PRIMARY KEY, CUSTOMER_ID INT NOT NULL, LIMIT_AMOUNT DECIMAL(12,2), FOREIGN KEY (CUSTOMER_ID) REFERENCES CRM.CUSTOMER(ID))");
        } catch (SQLException error) {
            throw new IllegalStateException(error);
        }
    }

    @Override
    public List<Map<String, String>> query(String database, String schema, String sql) {
        try (Connection connection = DriverManager.getConnection(URL); Statement statement = connection.createStatement(); ResultSet result = statement.executeQuery(sql)) {
            ResultSetMetaData meta = result.getMetaData();
            List<Map<String, String>> rows = new ArrayList<>();
            while (result.next()) {
                Map<String, String> row = new LinkedHashMap<>();
                for (int i = 1; i <= meta.getColumnCount(); i++) {
                    row.put(meta.getColumnLabel(i).toUpperCase(), result.getString(i));
                }
                rows.add(row);
            }
            return rows;
        } catch (SQLException error) {
            throw new IllegalStateException(error.getMessage(), error);
        }
    }

    @Override
    public int update(String database, String schema, String sql) {
        try (Connection connection = DriverManager.getConnection(URL); Statement statement = connection.createStatement()) {
            return statement.executeUpdate(sql);
        } catch (SQLException error) {
            throw new IllegalStateException(error.getMessage(), error);
        }
    }
}
