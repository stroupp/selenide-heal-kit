package com.example.microui.steps;

import com.example.microui.pages.AccountsPage;
import com.example.microui.pages.ShellPage;
import com.example.microui.pages.TransferPage;
import io.cucumber.java.en.Given;
import io.cucumber.java.en.Then;
import io.cucumber.java.en.When;

public class ShellSteps {
    private final ShellPage shell = new ShellPage();
    private final TransferPage transferPage = new TransferPage();
    private final AccountsPage accountsPage = new AccountsPage();

    @Given("the customer opens the shell")
    public void theCustomerOpensTheShell() {
        shell.openShell();
    }

    @When("the customer navigates to the transfer micro app")
    public void theCustomerNavigatesToTheTransferMicroApp() {
        shell.goToTransfer();
        transferPage.shouldBeLoaded();
    }

    @When("the customer navigates to the accounts micro app")
    public void theCustomerNavigatesToTheAccountsMicroApp() {
        shell.goToAccounts();
    }

    @When("the customer transfers {int} TRY to {string}")
    public void theCustomerTransfers(Integer amount, String recipient) {
        transferPage.transfer(String.valueOf(amount), recipient);
    }

    @Then("the transfer confirmation for {string} is shown")
    public void theTransferConfirmationIsShown(String recipient) {
        transferPage.shouldShowConfirmation(recipient);
    }

    @Then("the transfer form is hidden from plain selectors")
    public void theTransferFormIsHiddenFromPlainSelectors() {
        transferPage.shouldBeHiddenFromPlainSelectors();
    }

    @Then("the {string} account {string} is listed")
    public void theAccountIsListed(String accountId, String name) {
        accountsPage.shouldListAccount(accountId, name);
    }
}
