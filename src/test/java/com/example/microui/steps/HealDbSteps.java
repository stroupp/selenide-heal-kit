package com.example.microui.steps;

import com.example.microui.support.TestData;
import io.cucumber.java.After;
import io.cucumber.java.en.Given;

import java.util.Arrays;

/**
 * Kit steps for test data. The After hook removes every row a scenario inserted through TestData.
 * The two scenarios in heal-db.feature are run by the kit's tools (tools/db.mjs), not by hand.
 */
public class HealDbSteps {

    // Runs after the failure snapshot (order 20000) and before project hooks that close the browser.
    @After(order = 15000)
    public void removeInsertedRows() {
        TestData.cleanup();
    }

    @Given("the kit writes the structure of the requested tables")
    public void theKitWritesTheStructureOfTheRequestedTables() throws Exception {
        String tables = System.getProperty("heal.db.tables", "");
        if (tables.isBlank()) {
            return;
        }
        TestData.writeStructure(System.getProperty("heal.db.database", ""), System.getProperty("heal.db.schema", ""), Arrays.asList(tables.split(",")));
    }

    @Given("the kit checks the database connections")
    public void theKitChecksTheDatabaseConnections() {
        TestData.checkConnections(System.getProperty("heal.db.check", ""));
    }

    @Given("the kit removes leftover test rows")
    public void theKitRemovesLeftoverTestRows() {
        if (Boolean.getBoolean("heal.db.clean")) {
            System.out.println("HEAL-DB temizlenen: " + TestData.cleanLeftovers());
        }
    }
}
