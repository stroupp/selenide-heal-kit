package com.example.microui.pages;

import static com.codeborne.selenide.Condition.text;
import static com.codeborne.selenide.Condition.visible;
import static com.example.microui.support.Shell.byTestId;

public class CardsPage {
    public void shouldShowForm() {
        byTestId("cards-page").shouldBe(visible);
        byTestId("cards-card-select").shouldBe(visible);
        byTestId("cards-new-limit-input").shouldBe(visible);
        byTestId("cards-save-limit-button").shouldBe(visible);
    }

    public void setLimit(String card, String limit, boolean temporary) {
        byTestId("cards-card-select").selectOptionByValue(card);
        byTestId("cards-new-limit-input").setValue(limit);
        byTestId("cards-temporary-limit-checkbox").setSelected(temporary);
        byTestId("cards-save-limit-button").click();
    }

    public void saveWithoutLimit() {
        byTestId("cards-save-limit-button").click();
    }

    public void shouldShowResult(String expected) {
        byTestId("cards-confirmation-panel").shouldBe(visible);
        byTestId("cards-result-message").shouldHave(text(expected));
    }

    public void shouldShowError(String expected) {
        byTestId("cards-error-message").shouldHave(text(expected));
    }
}
