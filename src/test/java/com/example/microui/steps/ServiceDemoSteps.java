package com.example.microui.steps;

import com.example.microui.hooks.ServiceCalls;
import com.codeborne.selenide.Selenide;
import io.cucumber.java.en.Given;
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

    @Given("the accounts service answers with every account blocked")
    public void theAccountsServiceAnswersWithEveryAccountBlocked() {
        ServiceCalls.change("/api/accounts", "accounts[].blocked", true);
    }

    @Given("the accounts service answers with no account and status {int}")
    public void theAccountsServiceAnswersWithNoAccountAndStatus(int status) {
        ServiceCalls.answerWith("/api/accounts", "{\"accounts\":[]}");
        ServiceCalls.answerStatus("/api/accounts", status);
    }

    @Then("no account is listed and the page saw status {int}")
    public void noAccountIsListedAndThePageSawStatus(int status) {
        byTestId("accounts-list").should(exist);
        byTestId("accounts-item-checking").shouldNot(exist);
        Object seen = Selenide.executeJavaScript("var x = new XMLHttpRequest(); x.open('GET', '/api/accounts.json', false); x.send(); return x.status;");
        assertTrue(String.valueOf(seen).equals(String.valueOf(status)), "the page did not see the altered status");
        assertTrue(ServiceCalls.last("/api/accounts").status == status, "the recorded call does not carry the altered status");
    }

    @Then("an old style request also sees every account blocked")
    public void anOldStyleRequestAlsoSeesEveryAccountBlocked() {
        // XMLHttpRequest, as older clients use it: read as text and as JSON.
        String text = Selenide.executeJavaScript("var x = new XMLHttpRequest(); x.open('GET', '/api/accounts.json', false); x.send(); return x.responseText;");
        assertTrue(!text.contains("\"blocked\":false") && text.contains("\"blocked\":true"), "the text answer was not altered");
        Object flags = Selenide.executeAsyncJavaScript("var done = arguments[arguments.length - 1]; var x = new XMLHttpRequest(); x.responseType = 'json';"
            + "x.onload = function () { done(x.response.accounts.every(function (a) { return a.blocked === true; }) && x.status === 200); };"
            + "x.open('GET', '/api/accounts.json'); x.send();");
        assertTrue(Boolean.TRUE.equals(flags), "the JSON answer was not altered");
    }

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
