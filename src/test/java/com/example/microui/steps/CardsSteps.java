package com.example.microui.steps;

import com.example.microui.pages.CardsPage;
import com.example.microui.pages.ShellPage;
import io.cucumber.java.en.Then;
import io.cucumber.java.en.When;

public class CardsSteps {
    private final ShellPage shell = new ShellPage();
    private final CardsPage cardsPage = new CardsPage();

    @When("the customer navigates to the cards micro app")
    public void theCustomerNavigatesToTheCardsMicroApp() {
        shell.goToCards();
    }

    @Then("the card limit form is shown")
    public void theCardLimitFormIsShown() {
        cardsPage.shouldShowForm();
    }

    @When("the customer sets a temporary {string} card limit of {int} TRY")
    public void theCustomerSetsATemporaryCardLimit(String card, Integer limit) {
        cardsPage.setLimit(card, String.valueOf(limit), true);
    }

    @When("the customer saves the card limit without entering a value")
    public void theCustomerSavesTheCardLimitWithoutEnteringAValue() {
        cardsPage.saveWithoutLimit();
    }

    @Then("the card limit result mentions {string}")
    public void theCardLimitResultMentions(String expected) {
        cardsPage.shouldShowResult(expected);
    }

    @Then("the card limit error {string} is shown")
    public void theCardLimitErrorIsShown(String expected) {
        cardsPage.shouldShowError(expected);
    }
}
