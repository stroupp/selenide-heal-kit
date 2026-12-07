package com.example.microui.steps;

import com.example.microui.support.TestData;
import io.cucumber.java.en.Given;
import io.cucumber.java.en.Then;

import java.util.Map;

import static org.testng.Assert.assertEquals;

/** Testbed only: shows the insert, find, automatic delete pattern. */
public class DataDemoSteps {

    private static final String DB = "DEMO";
    private static final String SCHEMA = "CRM";

    @Given("a test customer with a card limit of {int}")
    public void aTestCustomerWithACardLimitOf(int limit) {
        TestData.insert(DB, SCHEMA, "INSERT INTO CRM.CUSTOMER (ID, FULL_NAME, SEGMENT) VALUES (900001, 'HEAL TEST', 'GOLD')",
            "DELETE FROM CRM.CUSTOMER WHERE ID = 900001");
        TestData.insert(DB, SCHEMA, "INSERT INTO CRM.CARD_LIMIT (ID, CUSTOMER_ID, LIMIT_AMOUNT) VALUES (900001, 900001, " + limit + ")",
            "DELETE FROM CRM.CARD_LIMIT WHERE ID = 900001");
    }

    @Then("the stored card limit of the test customer is {int}")
    public void theStoredCardLimitOfTheTestCustomerIs(int limit) {
        // -Ddata.demo.missing=true looks for a customer that does not exist, to show the "no data" failure.
        int customer = Boolean.getBoolean("data.demo.missing") ? 1 : 900001;
        Map<String, String> row = TestData.findOne("kart limiti olan test musterisi", DB, SCHEMA,
            "SELECT LIMIT_AMOUNT FROM CRM.CARD_LIMIT WHERE CUSTOMER_ID = " + customer);
        assertEquals((int) Double.parseDouble(row.get("LIMIT_AMOUNT")), limit);
    }

    @Then("no test customer is left in the database")
    public void noTestCustomerIsLeftInTheDatabase() {
        assertEquals(TestData.find(DB, SCHEMA, "SELECT ID FROM CRM.CUSTOMER WHERE ID = 900001").size(), 0);
    }
}
