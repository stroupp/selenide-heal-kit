package com.example.microui.pages;

import static com.codeborne.selenide.Condition.exist;
import static com.codeborne.selenide.Condition.text;
import static com.codeborne.selenide.Condition.visible;
import static com.codeborne.selenide.Selenide.$;
import static com.example.microui.support.Shell.byTestId;
import static com.example.microui.support.Shell.inMicroApp;

public class TransferPage {
    public void shouldBeLoaded() {
        byTestId("transfer-page").shouldBe(visible);
    }

    public void transfer(String amount, String recipient) {
        byTestId("recipient-name-input").setValue(recipient);
        byTestId("transfer-amount-input").setValue(amount);
        byTestId("transfer-submit-button").click();
    }

    public void shouldShowConfirmation(String recipient) {
        byTestId("transfer-confirmation-panel").shouldBe(visible);
        byTestId("transfer-confirmation-message").shouldHave(text(recipient));
    }

    public void shouldBeHiddenFromPlainSelectors() {
        // A plain selector searches only the light DOM, so it cannot see inside the micro app.
        $("[data-test-id='transfer-amount-input']").shouldNot(exist);
        // The same element is reachable once the micro app's shadow root is entered.
        inMicroApp("mfe-transfer", "[data-test-id='transfer-amount-input']").shouldBe(visible);
        // Deep search also reaches a second shadow level (micro app -> design system component).
        byTestId("ds-button-inner").shouldBe(visible);
    }
}
