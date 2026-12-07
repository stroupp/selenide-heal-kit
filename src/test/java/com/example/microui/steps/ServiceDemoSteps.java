package com.example.microui.steps;

import com.example.microui.hooks.ServiceCalls;
import io.cucumber.java.en.Then;

import java.util.List;
import java.util.Map;

import static com.codeborne.selenide.Condition.exist;
import static com.codeborne.selenide.Condition.text;
import static com.codeborne.selenide.Condition.visible;
import static com.example.microui.support.Shell.byTestId;
import static org.testng.Assert.assertTrue;

/** Testbed only: a scenario that checks the screen against what the service returned just now. */
public class ServiceDemoSteps {

    @Then("every account the service returned is listed with its state")
    public void everyAccountTheServiceReturnedIsListedWithItsState() {
        ServiceCalls.start();
        byTestId("accounts-page").shouldBe(visible);
        Map<String, Object> answer = ServiceCalls.last("/api/accounts").json();
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> accounts = (List<Map<String, Object>>) answer.get("accounts");
        assertTrue(!accounts.isEmpty(), "the service returned no account");
        for (Map<String, Object> account : accounts) {
            String id = String.valueOf(account.get("id"));
            byTestId("accounts-item-" + id).shouldHave(text(String.valueOf(account.get("name"))));
            // Rule: a blocked account carries the "(blocked)" mark, any other account does not.
            if (Boolean.TRUE.equals(account.get("blocked"))) {
                byTestId("accounts-text-blocked-" + id).shouldBe(visible);
            } else {
                byTestId("accounts-text-blocked-" + id).shouldNot(exist);
            }
        }
    }
}
