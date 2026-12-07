package com.example.microui.steps;

import com.example.microui.pages.ProfilePage;
import io.cucumber.java.en.Then;
import io.cucumber.java.en.When;

public class ProfileSteps {
    private final ProfilePage profilePage = new ProfilePage();

    @When("the customer navigates to the profile micro app")
    public void theCustomerNavigatesToTheProfileMicroApp() {
        profilePage.open();
    }

    @Then("the profile form is shown")
    public void theProfileFormIsShown() {
        profilePage.shouldShowForm();
    }

    @When("the customer saves the profile of {string} with e-mail {string}")
    public void theCustomerSavesTheProfile(String name, String email) {
        profilePage.save(name, email);
    }

    @Then("the profile result mentions {string}")
    public void theProfileResultMentions(String expected) {
        profilePage.shouldShowResult(expected);
    }
}
